// Acceptance scenario: Chat Send from the phone (spec 2026-12-22 phone chat send). Runs the
// production wiring the unit tests fake: index.ts hands the phone's commands the one send wiring,
// over the real terminal manager, screen mirror and hub. A card that is not `Scripted` takes the
// line, and claude gets it once. `claude` is a stand-in here: it draws the input box, and writes
// down each line it is sent.
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test as base, expect } from '../e2e/fixtures'
import { hookCommon, postHook } from '../e2e/support/hookPost'
import { pairedPhone, terminalIdOf, turnPhoneAccessOn } from './fakePhone'
import { givenLaunchedSession } from './given'
import type { MainFrame } from '../../src/shared/remote/protocol'

/** The stand-in's source: the version probe, then claude's empty box, with the `-n` name in its top
 *  border as claude draws it; a bracketed paste fills it, Enter appends the box's text to
 *  `received` and empties it. */
const fakeClaude = (received: string): string => `#!${process.execPath}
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
  } else return
  draw()
})
process.stdout.on('resize', draw)
draw()
`

/** What the stand-in was sent, one line per Enter. */
const linesIn = (file: string): string => (existsSync(file) ? readFileSync(file, 'utf8') : '')

/** Where the stand-in writes, in the test's own data folder. */
const receivedIn = (dataDir: string): string => path.join(dataDir, 'received.log')

const test = base.extend<{ received: string }>({
  received: async ({ appEnv }, provide) => provide(receivedIn(appEnv.dataDir)),
  appEnv: async ({ appEnv }, provide) => {
    const bin = path.join(appEnv.dataDir, 'claude')
    writeFileSync(bin, fakeClaude(receivedIn(appEnv.dataDir)))
    chmodSync(bin, 0o755)
    appEnv.env.CLAUDE_WATCHER_CLAUDE_BIN = bin
    await provide(appEnv)
  }
})

test.setTimeout(150000)

test('the phone sends a line into a card that is not Scripted, and claude gets it once', async ({
  app,
  page,
  appEnv,
  launchSession,
  received
}) => {
  const s =
    await test.step('Given a session the operator launched, waiting for input', async () => {
      const launched = await givenLaunchedSession(app, page, launchSession)
      const status = await postHook(launched.hookPath, {
        ...hookCommon(launched.sessionId, appEnv.pickDir),
        hook_event_name: 'Stop',
        stop_hook_active: false,
        last_assistant_message: 'Done.'
      })
      expect(status).toBe(200)
      return launched
    })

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
