// Acceptance scenario: a message the phone sends while claude works (spec 2026-12-23 phone chat
// composer, "Main"; machine M2). Runs the production wiring the unit tests fake: the chat service
// finds the session's transcript under claude's config folder, replays its queue lines into the
// newest `chat.page`, and each socket's activity watch reads the real screen mirror. `claude` is a
// stand-in here: it draws the input box, and after its first line prints new rows above it. The
// scenario writes the transcript lines itself, in claude's shapes.
import { appendFileSync, chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test as base, expect } from '../e2e/fixtures'
import { hookCommon, postHook } from '../e2e/support/hookPost'
import { pairedPhone, terminalIdOf, turnPhoneAccessOn, type FakePhone } from './fakePhone'
import { givenLaunchedSession } from './given'
import { queuedCommand, queueOperation } from '../../src/main/chat/test/queueLines'
import { user } from '../../src/main/chat/test/transcriptBuilder'
import type { ChatPage } from '../../src/shared/remote/chat'
import type { MainFrame } from '../../src/shared/remote/protocol'

/** The stand-in's source: the version probe, then claude's empty box, with the `-n` name in its top
 *  border; a bracketed paste fills it, Enter empties it and starts a reply that grows by one row
 *  every 300 ms, above the box. */
const fakeClaude = `#!${process.execPath}
if (process.argv.includes('--version')) {
  console.log('2.1.356 (Claude Code)')
  process.exit(0)
}
const at = process.argv.indexOf('-n')
const label = at === -1 ? '' : ' ' + process.argv[at + 1] + ' ─'
let box = ''
let said = 0
let reply = null
function draw() {
  const rule = '─'.repeat(process.stdout.columns)
  const rows = []
  for (let n = Math.max(1, said - 4); n <= said; n++) rows.push('reply row ' + n)
  const shown = box === '' ? '\\x1b[2mTry "fix the test"\\x1b[22m' : box
  rows.push(rule.slice(label.length) + label, '❯ ' + shown, rule)
  process.stdout.write(
    '\\x1b[2J\\x1b[H' + rows.join('\\r\\n') + '\\x1b[' + (rows.length - 1) + ';' + (3 + box.length) + 'H'
  )
}
process.stdin.setRawMode(true)
process.stdin.setEncoding('utf8')
process.stdin.on('data', (data) => {
  const paste = /\\x1b\\[200~(.*)\\x1b\\[201~/s.exec(data)
  if (paste) box += paste[1]
  else if (data === '\\r') {
    box = ''
    reply ??= setInterval(() => {
      said += 1
      draw()
    }, 300)
  } else return
  draw()
})
process.stdout.on('resize', draw)
draw()
`

const test = base.extend({
  appEnv: async ({ appEnv }, provide) => {
    const bin = path.join(appEnv.dataDir, 'claude')
    writeFileSync(bin, fakeClaude)
    chmodSync(bin, 0o755)
    appEnv.env.CLAUDE_WATCHER_CLAUDE_BIN = bin
    // The chat reads the transcript under claude's config folder: the test's own, never `~/.claude`.
    appEnv.env.CLAUDE_CONFIG_DIR = path.join(appEnv.dataDir, 'claude-config')
    await provide(appEnv)
  }
})

test.setTimeout(150000)

const LINE = 'also check the second case'

/** The newest chat page of the terminal. */
async function newestPage(phone: FakePhone, terminalId: string): Promise<ChatPage> {
  const answer = await phone.rpc('chat.page', { target: { kind: 'live', terminalId } })
  expect(answer).toMatchObject({ type: 'rpc.result', ok: true })
  return (answer as { output: ChatPage }).output
}

const promptsOf = (page: ChatPage, text: string): number =>
  page.items.filter((i) => i.kind === 'prompt' && i.text === text).length

type Activity = Extract<MainFrame, { type: 'chat.activity' }>

test('a line sent while claude works is queued on the newest page, then shown once as a prompt', async ({
  app,
  page,
  appEnv,
  launchSession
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
    return launched
  })

  const projectDir = path.join(appEnv.dataDir, 'claude-config', 'projects', 'work')
  const transcript = path.join(projectDir, `${s.sessionId}.jsonl`)
  const first = user('start the task', { parentUuid: null })
  const write = (...lines: { line: string }[]): void =>
    appendFileSync(transcript, lines.map((l) => l.line + '\n').join(''))
  mkdirSync(projectDir, { recursive: true })
  write(first)

  const frames: MainFrame[] = []

  const { phone, terminalId } = await test.step('And a paired phone that views it', async () => {
    await turnPhoneAccessOn(page)
    await page.keyboard.press('Escape')
    await expect(page.locator('[data-testid="settings-overlay"]')).toHaveCount(0)
    const paired = await pairedPhone(page, frames)
    const snapshot = await paired.waitFor(
      (f) => terminalIdOf(f, s.sessionId) !== '',
      'the board with the session'
    )
    const id = terminalIdOf(snapshot, s.sessionId)
    paired.send({ type: 'view', terminalId: id, cols: 50, rows: 20 })
    return { phone: paired, terminalId: id }
  })

  const beforeSend = phone.mark()

  await test.step('When the phone sends a line and claude queues it', async () => {
    // The view resized the terminal: until claude has redrawn its box main refuses the line
    // (`input_not_ready`) and writes nothing, so the phone asks again.
    await expect
      .poll(() => phone.rpc('chat.send', { terminalId, text: LINE }), { timeout: 10000 })
      .toMatchObject({ type: 'rpc.result', ok: true, output: { sent: true } })
    write(queueOperation('enqueue', LINE))
  })

  await test.step('Then the newest page has the text in `queued`, and no such prompt', async () => {
    await expect
      .poll(async () => (await newestPage(phone, terminalId)).queued, { timeout: 10000 })
      .toEqual([LINE])
    expect(promptsOf(await newestPage(phone, terminalId), LINE)).toBe(0)
  })

  await test.step('And activity frames say new text just arrived', async () => {
    // 0 is proof of a change: a screen that never changed gives null, or 10 s and more.
    const frame = await phone.waitFor(
      (f) => f.type === 'chat.activity' && f.quietMs === 0,
      'a chat.activity with new text',
      beforeSend
    )
    expect((frame as Activity).terminalId).toBe(terminalId)
    const sent = phone
      .raw()
      .filter((f) => (f as { type?: unknown }).type === 'chat.activity') as object[]
    for (const f of sent) expect(Object.keys(f).sort()).toEqual(['quietMs', 'terminalId', 'type'])
  })

  await test.step('When claude takes the message in the middle of the turn', async () => {
    write(queueOperation('remove'), queuedCommand(LINE, { parentUuid: first.uuid }))
  })

  await test.step('Then the newest page shows it as a prompt, once, with no `queued`', async () => {
    await expect
      .poll(async () => promptsOf(await newestPage(phone, terminalId), LINE), { timeout: 10000 })
      .toBe(1)
    expect(await newestPage(phone, terminalId)).not.toHaveProperty('queued')
  })

  phone.close()
})
