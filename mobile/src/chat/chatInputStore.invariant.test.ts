// Invariant I5 of the phone's Chat Send (spec 2026-12-22 "Invariants", M1): the box is emptied only by
// an `ok`, and only while it still holds the sent text. In every other case it holds the last edit:
// after a refusal, a timeout, a lost connection, a board clear and a snapshot that has the terminal.
// One request runs at a time, and the phone never sends again by itself.
// LOCKED once approved (`docs/agent/invariants.lock`): a builder never edits this file; changing an
// invariant is the owner's act.
import fc from 'fast-check'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Client } from '../connection/client'
import { RpcError } from '../connection/rpc'
import { useBoardStore } from '../screens/boardStore'
import { useChatInputStore } from './chatInputStore'

const T = 't1'
type Answer = 'ok' | 'input_has_draft' | 'rpc_timeout' | 'not_connected'
type Step =
  | { kind: 'edit'; text: string }
  | { kind: 'tap' }
  | { kind: 'answer'; answer: Answer }
  | { kind: 'reconnect' }

const stepArb: fc.Arbitrary<Step> = fc.oneof(
  fc.record({
    kind: fc.constant('edit' as const),
    text: fc.constantFrom('fix it', 'fix it and run the tests', 'hola, ¿qué tal?', '')
  }),
  fc.record({ kind: fc.constant('tap' as const) }),
  fc.record({
    kind: fc.constant('answer' as const),
    answer: fc.constantFrom<Answer>('ok', 'input_has_draft', 'rpc_timeout', 'not_connected')
  }),
  fc.record({ kind: fc.constant('reconnect' as const) })
)

const store = (): ReturnType<typeof useChatInputStore.getState> => useChatInputStore.getState()
const textNow = (): string => store().entries[T]?.text ?? ''
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

beforeEach(() => useChatInputStore.setState({ entries: {} }))

describe('I5: the box is emptied only by an ok for the text it still holds', () => {
  it('for any order of edits, taps, answers and reconnects', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(stepArb, { maxLength: 20 }), async (steps) => {
        useChatInputStore.setState({ entries: {} })
        const open: Array<{ text: string; settle: (a: Answer) => void }> = []
        let requests = 0
        const client = {
          request: (command: string, input: { body: { terminalId: string; text: string } }) => {
            expect(command).toBe('chat.send')
            expect(input.body.terminalId).toBe(T)
            requests += 1
            return new Promise((resolve, reject) =>
              open.push({
                text: input.body.text,
                settle: (a) =>
                  a === 'ok' ? resolve({ sent: true }) : reject(new RpcError(a, null))
              })
            )
          }
        } as unknown as Client
        let want = ''
        let taps = 0
        for (const s of steps) {
          if (s.kind === 'edit') {
            store().setText(T, s.text)
            want = s.text
          } else if (s.kind === 'tap') {
            if (open.length === 0 && want !== '') taps += 1
            void store().send(T, client)
          } else if (s.kind === 'answer') {
            const call = open.shift()
            call?.settle(s.answer)
            if (call !== undefined && s.answer === 'ok' && want === call.text) want = ''
          } else {
            useBoardStore.getState().clear()
            store().snapshot([T])
          }
          await settle()
          expect(open.length).toBeLessThanOrEqual(1)
          expect(textNow()).toBe(want)
        }
        expect(requests).toBe(taps)
      }),
      { numRuns: 100 }
    )
  }, 30_000)

  it('an edit made while sending survives the ok', async () => {
    let done: (v: unknown) => void = () => undefined
    const client = { request: () => new Promise((r) => (done = r)) } as unknown as Client
    store().setText(T, 'fix it')
    void store().send(T, client)
    store().setText(T, 'fix it and run the tests')
    done({ sent: true })
    await settle()
    expect(textNow()).toBe('fix it and run the tests')
  })
})
