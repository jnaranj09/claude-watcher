// Invariant I6 of the phone's Chat Send (spec 2026-12-22 "Invariants"): the message text is in no log
// line and in no answer. A marker goes through `chat.send` on the real remote server and the real send
// core three times: sent, refused by the card, and refused by the text rule.
// LOCKED once approved (`docs/agent/invariants.lock`): a builder never edits this file; changing an
// invariant is the owner's act.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeFakeContext } from '../../api/testSupport'
import { createGuardedSend } from '../../send/guardedSend'
import { createFakeClaude } from '../../send/test/fakeClaude'
import { RIG_TERMINAL, stillCardDeps } from '../../send/test/coreRig'
import { startTestRemote, type TestRemote } from '../test/testRemote'

const MARKER = 'MARK-7f3a'

let rig: TestRemote | null = null
afterEach(() => {
  rig?.stop()
  rig = null
  vi.restoreAllMocks()
})

async function answerFor(
  status: string,
  text: string,
  live: boolean
): Promise<{ result: unknown; seen: string[] }> {
  const lines: string[] = []
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      lines.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '))
    })
  }
  const deps = stillCardDeps({ scripted: false, status, log: lines })
  const fake = createFakeClaude()
  const core = createGuardedSend(
    live
      ? {
          ...deps,
          readScreen: (_id, cb) => cb(fake.screen()),
          write: (_id, data) => {
            fake.write(data)
            while (fake.step());
            fake.draw()
            return true
          }
        }
      : deps
  )
  const f = makeFakeContext()
  rig = await startTestRemote({
    context: {
      ...f.ctx,
      phoneChat: {
        send: (id, t) => core.send(id, t, 'operator'),
        stop: () => Promise.resolve({ ok: false, code: 'not_working' })
      }
    },
    log: (line) => lines.push(line)
  })
  const result = await rig.rpc('chat.send', { body: { terminalId: RIG_TERMINAL, text } })
  core.dispose()
  return { result, seen: [JSON.stringify(result), ...lines, ...f.log] }
}

describe('I6: the message text is never echoed', () => {
  it.each([
    ['sent', 'WaitingForInput', MARKER, true, { ok: true, output: { sent: true } }],
    [
      'refused by the card',
      'NeedsPermission',
      MARKER,
      false,
      { ok: false, code: 'input_not_ready' }
    ],
    [
      'refused by the text rule',
      'WaitingForInput',
      `${MARKER}\u0007`,
      false,
      { ok: false, status: 400, code: 'invalid_request' }
    ]
  ])('%s', async (_name, status, text, live, want) => {
    const { result, seen } = await answerFor(status, text, live)
    expect(result).toMatchObject(want)
    expect(seen.filter((line) => line.includes(MARKER))).toEqual([])
  })
})
