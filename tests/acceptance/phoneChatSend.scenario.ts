// Acceptance scenarios: Chat Send and Stop from the phone (spec 2026-12-22 phone chat send). They
// run the production wiring the unit tests fake: index.ts hands the phone's commands the one send
// wiring, over the real terminal manager, screen mirror, key hooks and hub. A card that is not
// `Scripted` takes the line, and claude gets it once; Stop sends claude one Esc and the card goes
// idle. `claude` is a stand-in here: it draws the input box, and writes down each line and each
// other key it is sent.
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test as base, expect } from '../e2e/fixtures'
import { pairedPhone, terminalIdOf, turnPhoneAccessOn } from './fakePhone'
import { givenLaunchedSession } from './given'
import { hookCommon, postHook } from '../e2e/support/hookPost'
import type { MainFrame } from '../../src/shared/remote/protocol'

/** The stand-in's source: the version probe, then claude's empty box, with the `-n` name in its top
 *  border as claude draws it; a bracketed paste fills it, Enter appends the box's text to
 *  `received` and empties it; any other input is appended to `keys`, one JSON string per read. */
const fakeClaude = (received: string, keys: string): string => `#!${process.execPath}
if (process.argv.includes('--version')) {
  console.log('2.1.356 (Claude Code)')
  process.exit(0)
}
const { appendFileSync } = require('node:fs')
const at = process.argv.indexOf('-n')
const label = at === -1 ? '' : ' ' + process.argv[at + 1] + ' ─'
let box = ''
function draw() {
  const rule = '─'.repeat(process.stdout.columns)
  const shown = box === '' ? '\\x1b[2mTry "fix the test"\\x1b[22m' : box
  process.stdout.write(
    '\\x1b[2J\\x1b[H' + rule.slice(label.length) + label + '\\r\\n❯ ' + shown + '\\r\\n' + rule +
      '\\x1b[2;' + (3 + box.length) + 'H'
  )
}
process.stdin.setRawMode(true)
process.stdin.setEncoding('utf8')
process.stdin.on('data', (data) => {
  const paste = /\\x1b\\[200~(.*)\\x1b\\[201~/s.exec(data)
  if (paste) box += paste[1]
  else if (data === '\\r') {
    appendFileSync(${JSON.stringify(received)}, box + '\\n')
    box = ''
  } else {
    appendFileSync(${JSON.stringify(keys)}, JSON.stringify(data) + '\\n')
    return
  }
  draw()
})
process.stdout.on('resize', draw)
draw()
`

/** What the stand-in was sent, one line per Enter. */
const linesIn = (file: string): string => (existsSync(file) ? readFileSync(file, 'utf8') : '')

/** Where the stand-in writes, in the test's own data folder. */
const receivedIn = (dataDir: string): string => path.join(dataDir, 'received.log')
const keysIn = (dataDir: string): string => path.join(dataDir, 'keys.log')

const test = base.extend<{ received: string; keys: string }>({
  received: async ({ appEnv }, provide) => provide(receivedIn(appEnv.dataDir)),
  keys: async ({ appEnv }, provide) => provide(keysIn(appEnv.dataDir)),
  appEnv: async ({ appEnv }, provide) => {
    const bin = path.join(appEnv.dataDir, 'claude')
    writeFileSync(bin, fakeClaude(receivedIn(appEnv.dataDir), keysIn(appEnv.dataDir)))
    chmodSync(bin, 0o755)
    appEnv.env.CLAUDE_WATCHER_CLAUDE_BIN = bin
    await provide(appEnv)
  }
})

test.setTimeout(150000)

test('the phone sends the first message into a card that is not Scripted, and claude gets it once', async ({
  app,
  page,
  launchSession,
  received
}) => {
  // No hook is posted: claude sends none before its first prompt, so the card is still
  // `Connecting` when the first message reaches it.
  const s = await test.step('Given a session the operator just launched', () =>
    givenLaunchedSession(app, page, launchSession))

  const frames: MainFrame[] = []

  const phone = await test.step('And a paired phone', async () => {
    await turnPhoneAccessOn(page)
    await page.keyboard.press('Escape')
    await expect(page.locator('[data-testid="settings-overlay"]')).toHaveCount(0)
    return pairedPhone(page, frames)
  })

  await test.step('When the phone sends a message into the card', async () => {
    const snapshot = await phone.waitFor(
      (f) => terminalIdOf(f, s.sessionId) !== '',
      'the board with the session'
    )
    const answer = await phone.rpc('chat.send', {
      terminalId: terminalIdOf(snapshot, s.sessionId),
      text: 'claim 3'
    })
    expect(answer).toMatchObject({ type: 'rpc.result', ok: true, output: { sent: true } })
  })

  await test.step('Then claude gets the line once', async () => {
    await expect.poll(() => linesIn(received), { timeout: 10000 }).toBe('claim 3\n')
  })

  phone.close()
})

test('the phone stops a Working claude with one Esc, and a second Stop at once is refused', async ({
  app,
  page,
  appEnv,
  launchSession,
  keys,
  received
}) => {
  const s = await test.step('Given a session claude is working in', async () => {
    const launched = await givenLaunchedSession(app, page, launchSession)
    const prompt = {
      ...hookCommon(launched.sessionId, appEnv.pickDir),
      hook_event_name: 'UserPromptSubmit'
    }
    expect(await postHook(launched.hookPath, prompt)).toBe(200)
    await expect(
      page.locator(`[data-column="working"] [data-session-id="${launched.sessionId}"]`)
    ).toBeAttached({ timeout: 5000 })
    return { ...launched, prompt }
  })

  const frames: MainFrame[] = []

  const { phone, terminalId } = await test.step('And a paired phone', async () => {
    await turnPhoneAccessOn(page)
    await page.keyboard.press('Escape')
    await expect(page.locator('[data-testid="settings-overlay"]')).toHaveCount(0)
    const paired = await pairedPhone(page, frames)
    const snapshot = await paired.waitFor(
      (f) => terminalIdOf(f, s.sessionId) !== '',
      'the board with the session'
    )
    return { phone: paired, terminalId: terminalIdOf(snapshot, s.sessionId) }
  })

  await test.step('When the phone presses Stop', async () => {
    const answer = await phone.rpc('chat.stop', { terminalId })
    expect(answer).toMatchObject({ type: 'rpc.result', ok: true, output: { stopped: true } })
  })

  // Only this wait sits between the two Stops: the second must reach main inside the 2 s window.
  await test.step('Then the card sits in Idle', async () => {
    await expect(
      page.locator(`[data-column="idle"] [data-session-id="${s.sessionId}"]`)
    ).toBeAttached({ timeout: 1500 })
  })

  await test.step('And a Stop right after the next prompt is refused', async () => {
    expect(await postHook(s.hookPath, s.prompt)).toBe(200)
    const answer = await phone.rpc('chat.stop', { terminalId })
    expect(answer).toMatchObject({ ok: false, code: 'stop_recent' })
  })

  // The pty keeps the order: once claude has a line sent after both Stops, it has every Esc.
  await test.step('And claude got one Esc in all', async () => {
    const line = { terminalId, text: 'claim 3' }
    // Main refuses a send for a moment after an operator's key (`input_recent`), and writes nothing.
    await expect
      .poll(() => phone.rpc('chat.send', line), { timeout: 10000 })
      .toMatchObject({ type: 'rpc.result', ok: true })
    await expect.poll(() => linesIn(received), { timeout: 10000 }).toBe('claim 3\n')
    expect(linesIn(keys)).toBe('"\\u001b"\n')
  })

  phone.close()
})
