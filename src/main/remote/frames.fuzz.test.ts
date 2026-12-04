// Fuzz target on the phone's frames (docs/threat-model.md T-P6, property tests with fast-check): any
// frame either parses or is dropped with `error {code:'bad_frame'}` and its issue path; it never
// throws into the socket's emitter, never closes the socket and never reaches a terminal or a
// command by accident.
//
// Seeds run in `npm test` with a small, fixed number of runs (FUZZ_RUNS unset). The weekly CI run
// (`.github/workflows/weekly.yml`) sets FUZZ_RUNS high. A failure prints fast-check's seed and the
// shrunk input: add that input as a plain test beside the fix.
import { describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'
import { makeFakeContext } from '../api/testSupport'
import { PhoneFrameSchema, PROTOCOL_VERSION } from '../../shared/remote/protocol'
import { createRemoteSessions, parseFrame } from './remoteSession'
import { makeFakeHub, makeFakeSocket, makeFakeTerminals } from './test/testRemote'
import { remoteCommands } from './commands'

const RUNS = Number(process.env.FUZZ_RUNS ?? 200)
const TIMEOUT_MS = Math.max(30000, RUNS * 50)

const KNOWN = [
  'type',
  'terminalId',
  'cols',
  'rows',
  'data',
  'id',
  'command',
  'input',
  'body',
  'protocolVersion',
  'appVersion'
]
const jsonish = fc.oneof(
  fc.jsonValue(),
  fc.dictionary(fc.constantFrom(...KNOWN), fc.jsonValue(), { maxKeys: 8 }),
  fc.object({ maxDepth: 3 })
)
const text = fc.oneof(
  jsonish.map((v) => JSON.stringify(v) ?? 'null'),
  fc.string({ maxLength: 300 }),
  fc.string({ unit: 'binary', maxLength: 300 })
)

/** The JSON value of `text`, or undefined when it is not JSON. */
function safeJson(t: string): unknown {
  try {
    return JSON.parse(t)
  } catch {
    return undefined
  }
}

/** A greeted session whose terminals and commands are watched. */
function greeted(): {
  socket: ReturnType<typeof makeFakeSocket>
  input: ReturnType<typeof vi.fn>
} {
  const input = vi.fn(() => true)
  const attach = createRemoteSessions({
    hub: makeFakeHub(),
    terminals: makeFakeTerminals({ input }),
    commands: remoteCommands,
    context: makeFakeContext().ctx,
    appVersion: 'test',
    log: () => undefined
  })
  const socket = makeFakeSocket()
  attach(socket, { id: 'dev', name: 'Pixel' })
  socket.deliver(
    JSON.stringify({ type: 'hello', protocolVersion: PROTOCOL_VERSION, appVersion: 'x' })
  )
  socket.sent.length = 0
  return { socket, input }
}

describe('phone frames fuzz', () => {
  it(
    'any frame either parses or is dropped with bad_frame',
    () => {
      fc.assert(
        fc.property(text, (t) => {
          const parsed = parseFrame(t)
          const { socket } = greeted()
          socket.deliver(t) // never throws into the emitter
          const frames = socket.frames()
          const bad = frames.filter((f) => f.type === 'error' && f.code === 'bad_frame')
          const others = frames.filter((f) => !bad.includes(f))
          // Dropped with bad_frame and its path, and nothing else is sent, the socket stays open.
          expect(bad).toEqual(
            parsed.ok ? [] : [{ type: 'error', code: 'bad_frame', path: parsed.path }]
          )
          expect(parsed.ok ? [] : others).toEqual([])
          expect(parsed.ok ? null : socket.closedWith).toBeNull()
          // What parses is exactly what the schema accepts.
          expect(parsed.ok).toBe(
            safeJson(t) !== undefined && PhoneFrameSchema.safeParse(safeJson(t)).success
          )
        }),
        { numRuns: RUNS }
      )
    },
    TIMEOUT_MS
  )

  it(
    'a binary frame is dropped with bad_frame',
    () => {
      fc.assert(
        fc.property(fc.string({ unit: 'binary', maxLength: 100 }), (t) => {
          const { socket } = greeted()
          socket.deliver(t, true)
          expect(socket.frames()).toEqual([{ type: 'error', code: 'bad_frame', path: '(root)' }])
        }),
        { numRuns: RUNS }
      )
    },
    TIMEOUT_MS
  )

  it(
    'a frame that is not an input never types, whatever it carries',
    () => {
      fc.assert(
        fc.property(jsonish, (v) => {
          const { socket, input } = greeted()
          const frame = JSON.stringify(v) ?? 'null'
          socket.deliver(frame)
          const typed = (v as { type?: unknown } | null)?.type === 'input'
          expect(typed ? 0 : input.mock.calls.length).toBe(0)
        }),
        { numRuns: RUNS }
      )
    },
    TIMEOUT_MS
  )
})
