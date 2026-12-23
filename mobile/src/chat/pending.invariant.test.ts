// Invariants I1, I2 and I3 of the phone Chat's pending messages (spec
// docs/superpowers/specs/2026-12-23-phone-chat-composer-design.md "Invariants", machine M1):
//   I1  one item ends at most one pending message, a message ends only as the M1 table says, and an
//       `unknown` one never ends on an item that was there before the tap;
//   I2  the `chat.send` requests are the accepted taps on Send and Try again; one is open at most;
//   I3  a sent text is in the box or in a bubble until main said ok, its item shows or the terminal
//       is gone; a `sent` or `Queued` one never goes back to the box.
// The test keeps its own list of facts (what was tapped, answered, taken, which item ids exist) and
// a stand-in for claude's queue and conversation; it knows nothing of how the store decides.
// LOCKED once approved (docs/agent/invariants.lock): a builder never edits this file; changing an
// invariant is the owner's act.
import fc from 'fast-check'
import { beforeEach, describe, expect, it } from 'vitest'
import type { ChatItem } from '@shared/remote/chat'
import type { RemoteSession } from '@shared/remote/protocol'
import type { Client } from '../connection/client'
import { RpcError } from '../connection/rpc'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { useBoardStore } from '../screens/boardStore'
import { useChatInputStore, type PendingMessage } from './chatInputStore'
import { chatKey, useChatStore } from './chatStore'

const T = 't1'
const SESSION = 's1'
const KEY = chatKey({ kind: 'live', terminalId: T })
/** Three texts, so that the same one is often sent twice. */
const TEXTS = ['continue', 'fix it', 'run it'] as const

type Answer = 'ok' | 'input_has_draft' | 'send_left_in_box' | 'rpc_timeout' | 'not_connected'
type Step =
  | { kind: 'edit'; text: string }
  | { kind: 'tap' }
  /** claude has the open request's text before the phone hears anything. */
  | { kind: 'arrive' }
  /** `arrived`: with no answer, whether claude got the text. */
  | { kind: 'answer'; answer: Answer; arrived: boolean }
  | { kind: 'retry'; pick: number }
  | { kind: 'takeBack'; pick: number }
  | { kind: 'claudeTakes' }
  | { kind: 'page' }
  | { kind: 'desktopPop' }
  | { kind: 'disconnect'; arrived: boolean }
  | { kind: 'connect' }
  | { kind: 'claudeAsks'; asks: boolean }

interface Scenario {
  /** A page had landed before the first tap. */
  loaded: boolean
  /** The prompts the conversation has before the first tap. */
  old: string[]
  steps: Step[]
}

/** What the test knows of one message the owner sent. */
interface Fact {
  id: number
  text: string
  /** The answer of the last request; null while it is open. */
  answer: Answer | null
  /** A page was held at the last tap. */
  loaded: boolean
  /** The item ids that were there at the last tap. */
  there: Set<string>
  /** The desktop pulled it back from claude's queue: it never gets an item of its own. */
  popped: boolean
  /** The place of its last tap among all taps. */
  order: number
}

interface Call {
  fact: Fact | null
  text: string
  arrived: boolean
  resolve(value: unknown): void
  reject(error: unknown): void
}

interface World {
  loaded: boolean
  box: string
  asks: boolean
  connected: boolean
  items: ChatItem[]
  queue: Fact[]
  /** The phone's last page. */
  held: { items: ChatItem[]; queued: string[] }
  open: Call[]
  requests: number
  taps: number
  facts: Map<number, Fact>
  /** Every fact ever made, also the ones that left. */
  all: Fact[]
  /** The facts whose message left the list by an answer or a page. */
  ended: Fact[]
  client: Pick<Client, 'request'>
}

const card = (status: string): RemoteSession => ({
  id: 'card-1',
  sessionName: 'one',
  projectPath: '/p',
  status,
  column: status === 'Working' ? 'working' : 'needs-you',
  enteredColumnAt: 1,
  pid: 1,
  workspaceId: 'w',
  tagIds: [],
  terminalId: T
})

const hanging = {
  request: () => new Promise(() => undefined),
  onFrame: () => () => undefined
} as unknown as Client

const store = (): ReturnType<typeof useChatInputStore.getState> => useChatInputStore.getState()
const pendingNow = (): PendingMessage[] => store().entries[T]?.pending ?? []
const boxNow = (): string => store().entries[T]?.text ?? ''
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0))
const prompt = (id: string, text: string): ChatItem => ({ kind: 'prompt', id, text, cut: false })

function holdPage(items: ChatItem[], queued: string[], sessionId: string | null): void {
  useChatStore.setState((s) => {
    const entry = s.entries[KEY]
    if (entry === undefined) throw new Error('no chat entry')
    return { entries: { ...s.entries, [KEY]: { ...entry, sessionId, items, queued } } }
  })
}

function makeWorld(scenario: Pick<Scenario, 'loaded' | 'old'>): World {
  useChatInputStore.setState({ entries: {} })
  useBoardStore.getState().applySnapshot([card('Working')])
  useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
  useChatStore.getState().close(KEY)
  useChatStore.getState().open(KEY, { kind: 'live', terminalId: T }, hanging)
  const items = scenario.old.map((text, i) => prompt(`old${i}`, text))
  const world: World = {
    loaded: scenario.loaded,
    box: '',
    asks: false,
    connected: true,
    items,
    queue: [],
    held: { items: scenario.loaded ? [...items] : [], queued: [] },
    open: [],
    requests: 0,
    taps: 0,
    facts: new Map(),
    all: [],
    ended: [],
    client: {
      request: (command: string, input: unknown) => {
        const { body } = input as { body: { terminalId: string; text: string } }
        expect([command, body.terminalId]).toEqual(['chat.send', T])
        world.requests += 1
        return new Promise((resolve, reject) =>
          world.open.push({ fact: null, text: body.text, arrived: false, resolve, reject })
        )
      }
    } as unknown as Pick<Client, 'request'>
  }
  holdPage(world.held.items, [], scenario.loaded ? SESSION : null)
  return world
}

const mayRequest = (w: World): boolean => w.open.length === 0 && w.connected && !w.asks

/** What a tap, just counted, notes on its fact. */
function atTap(w: World): Omit<Fact, 'id' | 'text'> {
  const seen = w.loaded ? w.held.items : w.items
  const there = new Set(seen.map((i) => i.id))
  return { loaded: w.loaded, there, answer: null, popped: false, order: w.taps }
}

/** Claude gets the text of the open request. */
function deliver(call: Call, w: World): void {
  if (call.arrived || call.fact === null) return
  call.arrived = true
  w.queue.push(call.fact)
}

function answerCall(w: World, asked: Answer, arrived: boolean): void {
  const call = w.open.shift()
  if (call === undefined || call.fact === null) return
  const refusal = asked === 'input_has_draft' || asked === 'send_left_in_box'
  // A text claude already has cannot be refused.
  const answer: Answer = refusal && call.arrived ? 'ok' : asked
  const noAnswer = answer === 'rpc_timeout' || answer === 'not_connected'
  if (answer === 'ok' || (noAnswer && arrived)) deliver(call, w)
  call.fact.answer = answer
  if (answer === 'ok') call.resolve({ sent: true })
  else call.reject(new RpcError(answer, null))
}

function tap(w: World): void {
  const accepted = mayRequest(w) && w.box !== ''
  const before = new Set(pendingNow().map((m) => m.id))
  const text = w.box
  void store().send(T, w.client)
  if (!accepted) return
  w.taps += 1
  w.box = ''
  const added = pendingNow().filter((m) => !before.has(m.id))
  expect(added.map((m) => m.text)).toEqual([text])
  const fact: Fact = { id: (added[0] as PendingMessage).id, text, ...atTap(w) }
  w.facts.set(fact.id, fact)
  w.all.push(fact)
  const call = w.open.at(-1)
  expect(call?.text).toBe(text)
  Object.assign(call as Call, { fact })
}

const picked = (pick: number): PendingMessage | undefined => {
  const pending = pendingNow()
  return pending[pick % Math.max(pending.length, 1)]
}

function retry(w: World, pick: number): void {
  const message = picked(pick)
  if (message === undefined) return
  const fact = w.facts.get(message.id) as Fact
  const accepted = mayRequest(w) && fact.answer === 'input_has_draft'
  void store().retry(T, message.id, w.client)
  if (!accepted) return
  w.taps += 1
  Object.assign(fact, atTap(w))
  const call = w.open.at(-1)
  expect(call?.text).toBe(fact.text)
  Object.assign(call as Call, { fact })
}

/** Refused, or with no answer and not in the queue the phone holds. */
function mayTakeBack(w: World, fact: Fact): boolean {
  if (fact.answer === 'input_has_draft' || fact.answer === 'send_left_in_box') return true
  const noAnswer = fact.answer === 'rpc_timeout' || fact.answer === 'not_connected'
  return noAnswer && !w.held.queued.includes(fact.text)
}

function takeBack(w: World, pick: number): void {
  const message = picked(pick)
  if (message === undefined) return
  const fact = w.facts.get(message.id) as Fact
  const allowed = mayTakeBack(w, fact)
  store().takeBack(T, message.id)
  expect(pendingNow().some((m) => m.id === message.id)).toBe(!allowed)
  if (!allowed) return
  w.box = [fact.text, w.box].filter((t) => t !== '').join(' ')
  w.facts.delete(message.id)
}

function claudeTakes(w: World): void {
  const fact = w.queue.shift()
  if (fact !== undefined) w.items.push(prompt(`p${w.items.length}`, fact.text))
}

function landPage(w: World): void {
  w.loaded = true
  w.held = { items: [...w.items], queued: w.queue.map((f) => f.text) }
  holdPage(w.held.items, w.held.queued, SESSION)
  store().pageLanded(T, { ...w.held, sessionId: SESSION })
}

function connection(w: World, connected: boolean): void {
  w.connected = connected
  useConnectionStore.setState({ state: connected ? 'connected' : 'connecting' })
}

function apply(w: World, step: Step): void {
  switch (step.kind) {
    case 'edit':
      store().setText(T, step.text)
      w.box = step.text
      return
    case 'tap':
      return tap(w)
    case 'arrive':
      return w.open.forEach((call) => deliver(call, w))
    case 'answer':
      return answerCall(w, step.answer, step.arrived)
    case 'retry':
      return retry(w, step.pick)
    case 'takeBack':
      return takeBack(w, step.pick)
    case 'claudeTakes':
      return claudeTakes(w)
    case 'page':
      return landPage(w)
    case 'desktopPop':
      w.queue.splice(0).forEach((fact) => (fact.popped = true))
      return
    case 'disconnect':
      connection(w, false)
      return answerCall(w, 'not_connected', step.arrived)
    case 'connect':
      return connection(w, true)
    case 'claudeAsks':
      w.asks = step.asks
      useBoardStore.getState().applySnapshot([card(step.asks ? 'NeedsPermission' : 'Working')])
  }
}

const noAnswer = (f: Fact): boolean => f.answer === 'rpc_timeout' || f.answer === 'not_connected'

/** The table's row "the item of a later message shows": claude takes texts in order, so `f` then has
 *  an item of its own too, unless that item was in truth the one of a same-text message with no
 *  answer, tapped before `f`. Only then may `f` end by this row with no item. */
const endedByALaterOne = (w: World, f: Fact): boolean =>
  w.ended.some(
    (later) =>
      later.order > f.order &&
      w.all.some((u) => u.order < f.order && u.text === later.text && noAnswer(u))
  )

/** A message with no item of its own that may still end: main said ok, and claude no longer has it
 *  (pulled back), or no page was held at the tap (its item cannot be told from an old one), or the
 *  row above. */
const mayEndWithoutItem = (w: World, f: Fact): boolean =>
  f.answer === 'ok' && (f.popped || !f.loaded || endedByALaterOne(w, f))

/** Every other ended message has an item of its own: its text, not there at the tap, and no other
 *  message's. The items only grow, so each `there` is a start of the list, and giving the most
 *  limited message its item first finds a full match whenever one exists. */
function expectOwnItems(w: World): void {
  const taken = new Set<string>()
  const needing = w.ended.filter((f) => !mayEndWithoutItem(w, f))
  for (const fact of [...needing].sort((a, b) => b.there.size - a.there.size)) {
    const own = w.items.find(
      (i) =>
        i.kind === 'prompt' && i.text === fact.text && !fact.there.has(i.id) && !taken.has(i.id)
    )
    expect(own, `an item of its own for "${fact.text}" (${fact.answer})`).toBeDefined()
    taken.add((own as ChatItem).id)
  }
}

const STATE_AFTER: Record<Answer, object> = {
  ok: { kind: 'sent' },
  input_has_draft: { kind: 'refused', code: 'input_has_draft' },
  send_left_in_box: { kind: 'refused', code: 'send_left_in_box' },
  rpc_timeout: { kind: 'unknown' },
  not_connected: { kind: 'unknown' }
}

/** Takes the messages that left the list into `ended`; only a sent or unanswered one may leave. */
function noteEnded(w: World): void {
  const held = new Set(pendingNow().map((m) => m.id))
  for (const fact of w.facts.values()) {
    if (held.has(fact.id)) continue
    expect(['ok', 'rpc_timeout', 'not_connected'], 'a message that ended').toContain(fact.answer)
    w.ended.push(fact)
    w.facts.delete(fact.id)
  }
}

function expectInvariants(w: World): void {
  noteEnded(w)
  expectOwnItems(w)
  expect(w.requests).toBe(w.taps)
  expect(w.open.length).toBeLessThanOrEqual(1)
  expect(boxNow()).toBe(w.box)
  const shown = pendingNow().map((m) => ({ id: m.id, text: m.text, state: m.state }))
  const wanted = [...w.facts.values()].map((f) => ({
    id: f.id,
    text: f.text,
    state: f.answer === null ? { kind: 'sending' } : STATE_AFTER[f.answer]
  }))
  const byId = (a: { id: number }, b: { id: number }): number => a.id - b.id
  expect(shown.sort(byId)).toEqual(wanted.sort(byId))
}

async function run(scenario: Scenario): Promise<World> {
  const world = makeWorld(scenario)
  for (const step of scenario.steps) {
    apply(world, step)
    await settle()
    expectInvariants(world)
  }
  return world
}

const textArb = fc.constantFrom<string>(...TEXTS)
const answerArb = fc.constantFrom<Answer>(
  'ok',
  'ok',
  'ok',
  'input_has_draft',
  'send_left_in_box',
  'rpc_timeout',
  'not_connected'
)
const one = <K extends Step['kind']>(kind: K): fc.Arbitrary<{ kind: K }> => fc.constant({ kind })
/** A Send of a typed text and its answer in one piece, so that runs get far often. */
const sendArb: fc.Arbitrary<Step[]> = fc
  .tuple(textArb, answerArb, fc.boolean())
  .map(([text, answer, arrived]) => [
    { kind: 'edit', text },
    { kind: 'tap' },
    { kind: 'answer', answer, arrived }
  ])
const single = (arb: fc.Arbitrary<Step>): fc.Arbitrary<Step[]> => arb.map((s) => [s])
const stepsArb: fc.Arbitrary<Step[]> = fc
  .array(
    fc.oneof(
      { weight: 6, arbitrary: sendArb },
      {
        weight: 2,
        arbitrary: single(
          fc.record({
            kind: fc.constant('edit' as const),
            text: fc.oneof(textArb, fc.constant(''))
          })
        )
      },
      { weight: 3, arbitrary: single(one('tap')) },
      { weight: 1, arbitrary: single(one('arrive')) },
      // claude takes a message and the phone reads it: the way a bubble ends.
      { weight: 6, arbitrary: fc.constant<Step[]>([{ kind: 'claudeTakes' }, { kind: 'page' }]) },
      {
        weight: 3,
        arbitrary: single(
          fc.record({
            kind: fc.constant('answer' as const),
            answer: answerArb,
            arrived: fc.boolean()
          })
        )
      },
      {
        weight: 2,
        arbitrary: single(fc.record({ kind: fc.constant('retry' as const), pick: fc.nat(5) }))
      },
      {
        weight: 2,
        arbitrary: single(fc.record({ kind: fc.constant('takeBack' as const), pick: fc.nat(5) }))
      },
      { weight: 4, arbitrary: single(one('claudeTakes')) },
      { weight: 6, arbitrary: single(one('page')) },
      { weight: 1, arbitrary: single(one('desktopPop')) },
      {
        weight: 1,
        arbitrary: single(
          fc.record({ kind: fc.constant('disconnect' as const), arrived: fc.boolean() })
        )
      },
      { weight: 2, arbitrary: single(one('connect')) },
      {
        weight: 1,
        arbitrary: single(
          fc.record({ kind: fc.constant('claudeAsks' as const), asks: fc.boolean() })
        )
      }
    ),
    { maxLength: 18, size: 'max' }
  )
  .map((groups) => groups.flat())
const scenarioArb: fc.Arbitrary<Scenario> = fc.record({
  loaded: fc.boolean(),
  old: fc.array(textArb, { maxLength: 3 }),
  steps: stepsArb
})

const type = (text: string): Step[] => [{ kind: 'edit', text }, { kind: 'tap' }]
const answered = (answer: Answer, arrived = true): Step => ({ kind: 'answer', answer, arrived })
const taken: Step = { kind: 'claudeTakes' }
const page: Step = { kind: 'page' }

/** The runs that broke the model, or would break a simpler store: always tried. */
const KNOWN: Array<[Scenario]> = [
  // Two sent messages with one text and one item between them.
  [
    {
      loaded: true,
      old: [],
      steps: [
        ...type('continue'),
        answered('ok'),
        ...type('continue'),
        answered('ok'),
        taken,
        page,
        page,
        page
      ]
    }
  ],
  // No answer, with the same text already in the conversation.
  [
    { loaded: true, old: ['continue'], steps: [...type('continue'), answered('rpc_timeout'), page] }
  ],
  [
    {
      loaded: false,
      old: ['continue'],
      steps: [...type('continue'), answered('rpc_timeout'), page]
    }
  ],
  // No answer for the first, the second arrives: one item.
  [
    {
      loaded: true,
      old: [],
      steps: [
        ...type('continue'),
        answered('rpc_timeout', false),
        ...type('continue'),
        answered('ok'),
        taken,
        page,
        page
      ]
    }
  ]
]

beforeEach(() => useChatInputStore.setState({ entries: {} }))

describe('I1, I2, I3: pending messages', () => {
  it('hold for any order of typing, taps, answers, pages, claude and the desktop', async () => {
    await fc.assert(
      fc.asyncProperty(scenarioArb, async (scenario) => {
        await run(scenario)
      }),
      { numRuns: 400, examples: KNOWN }
    )
  }, 120_000)

  it('a message main said ok takes the item before an older one with no answer', async () => {
    const world = await run(KNOWN[3]?.[0] as Scenario)
    expect(pendingNow().map((m) => m.state.kind)).toEqual(['unknown'])
    expect(world.ended.map((f) => f.answer)).toEqual(['ok'])
  })
})
