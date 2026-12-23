// What the Chat layer draws after the conversation (spec 2026-12-23 "Phone", "Texts"): the pending
// bubbles with their state, reason and `Try again`, the dots, and the scroll to the end on a Send.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { Text as NativeText } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CHAT_SEND_REFUSALS, type ChatSendRefusal } from '@shared/remote/chatInput'
import type { RemoteSession } from '@shared/remote/protocol'
import type { Client } from '../connection/client'
import { RpcError, type RpcFailureCode } from '../connection/rpc'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { WORDS } from '../copy'
import { useBoardStore } from '../screens/boardStore'
import { ClientProvider } from '../screens/ClientContext'
import { size, space } from '../ui/tokens'
import { useActivityStore } from './activityStore'
import { useChatInputStore } from './chatInputStore'
import { chatKey, useChatStore, type ChatEntry } from './chatStore'
import { ChatLayer } from './ChatLayer'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('expo-clipboard', () => ({ setStringAsync: () => Promise.resolve(true) }))

const T = 't1'
const target = { kind: 'live', terminalId: T } as const
const KEY = chatKey(target)
const card = (status: string): RemoteSession => ({
  id: '0f170000-0000-4000-8000-0000000000a1',
  sessionName: 'fix-auth',
  projectPath: '/p',
  status,
  column: status === 'Working' ? 'working' : 'idle',
  enteredColumnAt: 1,
  pid: 1,
  workspaceId: 'w',
  tagIds: [],
  terminalId: T
})
const board = (status: string): void => {
  act(() => useBoardStore.getState().applySnapshot([card(status)]))
}

let calls: Array<{ command: string; ok: () => void; fail: (code: RpcFailureCode) => void }>
const client = {
  onFrame: () => () => undefined,
  request: (command: string) =>
    new Promise<unknown>((resolve, reject) => {
      calls.push({
        command,
        ok: () => resolve({}),
        fail: (code) => reject(new RpcError(code, null))
      })
    })
} as unknown as Client

let tree: ReactTestRenderer | undefined
const scrollToEnd = vi.fn()

const chat = (change: Partial<ChatEntry>): void => {
  act(() =>
    useChatStore.setState((s) => {
      const entry = s.entries[KEY]
      if (entry === undefined) throw new Error('no chat entry')
      return { entries: { ...s.entries, [KEY]: { ...entry, ...change } } }
    })
  )
}

async function render(exitPanel: React.JSX.Element | null = null): Promise<void> {
  await act(async () => {
    tree = create(
      <ClientProvider value={client}>
        <ChatLayer terminalId={T} target={target} exitPanel={exitPanel} />
      </ClientProvider>,
      {
        createNodeMock: (e) =>
          (e.props as { testID?: string }).testID === 'chat-list' ? { scrollToEnd } : null
      }
    )
  })
}

const root = (): ReactTestInstance => (tree as ReactTestRenderer).root
/** The words of a node; the lone space that `Text`'s `hug` ends in is no word. */
const textIn = (node: ReactTestInstance | string): string =>
  typeof node === 'string' ? (node === ' ' ? '' : node) : node.children.map(textIn).join('')
const host = (testID: string): ReactTestInstance[] =>
  root().findAll((n) => typeof n.type === 'string' && n.props.testID === testID)
const tail = (): ReactTestInstance => host('chat-tail')[0] as ReactTestInstance
const tailText = (): string => textIn(tail())
const pressables = (within: ReactTestInstance): ReactTestInstance[] =>
  within.findAll((n) => String(n.type) === 'Pressable')
const retries = (): ReactTestInstance[] =>
  pressables(tail()).filter((n) => textIn(n) === WORDS.tryAgain)
const bubbles = (): ReactTestInstance[] => host('chat-pending')
const sends = (): typeof calls => calls.filter((c) => c.command === 'chat.send')
const press = (node: ReactTestInstance | undefined): Promise<void> =>
  act(async () => (node?.props.onPress as () => void)())

async function send(text: string): Promise<void> {
  act(() => useChatInputStore.getState().setText(T, text))
  await act(async () => void useChatInputStore.getState().send(T, client))
}
const answer = (call: () => void): Promise<void> => act(async () => call())
const ok = (): Promise<void> => answer(() => sends().at(-1)?.ok())
const fail = (code: RpcFailureCode): Promise<void> => answer(() => sends().at(-1)?.fail(code))
const textNow = (): string | undefined => useChatInputStore.getState().entries[T]?.text

beforeEach(() => {
  calls = []
  scrollToEnd.mockClear()
  useChatInputStore.setState({ entries: {} })
  useActivityStore.setState({ last: null })
  useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
  useBoardStore.getState().applySnapshot([card('WaitingForInput')])
  useChatStore.getState().open(KEY, target, client)
  chat({ phase: 'shown', sessionId: 's1' })
})
afterEach(() => {
  if (tree !== undefined) act(() => tree?.unmount())
  tree = undefined
  useChatStore.getState().close(KEY)
})

describe('the tail with no items held', () => {
  it('nothing to draw leaves the empty line', async () => {
    await render()
    expect(textIn(root())).toContain(WORDS.chatEmptyLive)
    expect(host('chat-tail')).toEqual([])
  })

  it('a bubble takes the place of the empty line', async () => {
    await render()
    await send('fix it')
    expect(tailText()).toBe(`fix it${WORDS.sendingMessage}`)
    expect(textIn(root())).not.toContain(WORDS.chatEmptyLive)
  })

  it('while the page loads: the bubble, and no spinner', async () => {
    chat({ phase: 'loading', sessionId: null })
    await render()
    await send('fix it')
    expect(tailText()).toContain('fix it')
    expect(textIn(root())).not.toContain(WORDS.chatLoading)
  })

  it('after a failed load: the bubble under the banner', async () => {
    chat({ phase: 'failed', failure: 'internal', sessionId: null })
    await render()
    await send('fix it')
    const all = textIn(root())
    expect(all.indexOf(WORDS.chatLoadFailed)).toBeGreaterThanOrEqual(0)
    expect(all.indexOf(WORDS.chatLoadFailed)).toBeLessThan(all.indexOf('fix it'))
  })

  it('the dots stand there while claude works', async () => {
    board('Working')
    await render()
    expect(tail().findAll((n) => n.props.accessibilityLabel === WORDS.claudeWorking)).not.toEqual(
      []
    )
    act(() =>
      useActivityStore.setState({ last: { terminalId: T, quietMs: 25_000, at: Date.now() } })
    )
    expect(tailText()).toBe(WORDS.nothingNewFor('20s'))
  })
})

const REASONS: Record<ChatSendRefusal, string | null> = {
  session_not_live: WORDS.sessionNotRunning,
  claude_untested: 'Chat cannot send to this claude version yet. Use Terminal.',
  input_not_ready: 'Claude is not ready for a message. Check Terminal.',
  input_has_draft: 'Finish or clear the draft in Terminal.',
  input_recent: null,
  send_in_progress: null,
  send_not_confirmed: null,
  send_left_in_box: 'The message may still be in Terminal: finish or clear it there.',
  input_no_room: "Too long for the terminal's size now. Use Terminal."
}

describe('a message that was not sent', () => {
  it('says Not sent with Try again, which sends once per tap', async () => {
    await render()
    await send('fix it')
    await fail('input_recent')
    expect(tailText()).toBe(`fix it${WORDS.notSent}${WORDS.tryAgain}`)
    const [retry] = retries()
    await press(retry)
    expect(sends()).toHaveLength(2)
    expect(tailText()).toBe(`fix it${WORDS.sendingMessage}`)
  })

  it.each([...CHAT_SEND_REFUSALS, 'internal' as const])('%s: its reason', async (code) => {
    await render()
    await send('fix it')
    await fail(code)
    const reason = code === 'internal' ? null : REASONS[code]
    const left = code === 'send_left_in_box'
    expect(tailText()).toBe(
      [
        'fix it',
        WORDS.notSent,
        left ? '' : WORDS.tryAgain,
        reason ?? '',
        left ? WORDS.tapToEdit : ''
      ].join('')
    )
  })

  it('the state is a polite live region', async () => {
    await render()
    await send('fix it')
    await fail('input_recent')
    const region = tail().find(
      (n) => String(n.type) === 'View' && n.props.accessibilityLiveRegion === 'polite'
    )
    expect(textIn(region)).toContain(WORDS.notSent)
  })

  it('while claude waits, a kept text that cannot go gives no reason', async () => {
    board('NeedsPermission')
    await render()
    act(() => useChatInputStore.getState().setText(T, '!ls'))
    expect(textIn(root())).not.toContain(WORDS.sendInTerminal)
    board('YourTurn')
    expect(textIn(root())).toContain(WORDS.sendInTerminal)
  })

  it('Try again is drawn off while it would send nothing', async () => {
    await render()
    await send('fix it')
    await fail('input_recent')
    act(() => useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connecting' }))
    expect(retries()[0]?.props.disabled).toBe(true)
    expect(retries()[0]?.props.accessibilityState).toEqual({ disabled: true })
  })

  it('Try again is 8 dp under the bubble, 32 dp high, and takes 16 dp more below', async () => {
    await render()
    await send('fix it')
    await fail('input_recent')
    const [retry] = retries()
    expect((retry?.props.style as { minHeight: number }).minHeight).toBe(size.compact)
    expect(retry?.props.hitSlop).toEqual({ bottom: space.lg })
    // The row's margin is all that stands between the bubble and the button.
    const row = tail().find(
      (n) =>
        String(n.type) === 'View' &&
        (n.props.style as { marginTop?: number }).marginTop !== undefined
    )
    expect(textIn(row)).toBe(`${WORDS.notSent}${WORDS.tryAgain}`)
    expect((row.props.style as { marginTop: number }).marginTop).toBe(space.sm)
  })

  it('the reason, which stands on that target, lets a touch through', async () => {
    await render()
    await send('fix it')
    await fail('input_has_draft')
    const passThrough = tail().findAll(
      (n) => String(n.type) === 'View' && n.props.pointerEvents === 'none'
    )
    expect(passThrough.map(textIn)).toContain(WORDS.draftInTerminal)
  })

  it('a tap on the bubble puts the text back, and its TalkBack hint says so', async () => {
    await render()
    await send('fix it')
    await fail('input_recent')
    const [bubble] = bubbles()
    expect(bubble?.props.accessibilityHint).toBe(WORDS.tapToEdit)
    await press(bubble)
    expect(textNow()).toBe('fix it')
    expect(host('chat-tail')).toEqual([])
    expect(sends()).toHaveLength(1)
  })
})

describe('a message with no answer', () => {
  it('says so, with the way to edit it and no Try again', async () => {
    await render()
    await send('fix it')
    await fail('rpc_timeout')
    expect(tailText()).toBe(`fix it${WORDS.mayHaveArrived}${WORDS.tapToEdit}`)
    await press(bubbles()[0])
    expect(textNow()).toBe('fix it')
  })

  it('once queued it cannot be taken back', async () => {
    await render()
    await send('fix it')
    await fail('rpc_timeout')
    chat({ queued: ['fix it'] })
    expect(tailText()).toBe(`fix it${WORDS.queued}`)
    expect(pressables(tail())).toEqual([])
  })
})

describe('a message main took', () => {
  it('has no label, no tap and no button until the queue is read', async () => {
    await render()
    await send('fix it')
    await ok()
    expect(tailText()).toBe('fix it')
    expect(pressables(tail())).toEqual([])
  })
})

describe('after the terminal exited', () => {
  it.each<RpcFailureCode>(['input_has_draft', 'send_left_in_box', 'rpc_timeout'])(
    '%s: nothing to press, the text can be selected',
    async (code) => {
      await render(<NativeText>gone</NativeText>)
      await send('fix it')
      await fail(code)
      expect(pressables(tail())).toEqual([])
      expect(tailText()).not.toContain(WORDS.tapToEdit)
      const text = tail().find((n) => n.type === NativeText && textIn(n) === 'fix it')
      expect(text.props.selectable).toBe(true)
    }
  )
})

describe('the bubble', () => {
  it('500 characters wrap inside 85 % of the width', async () => {
    await render()
    await send('a'.repeat(500))
    const column = tail().find(
      (n) =>
        String(n.type) === 'View' && (n.props.style as { maxWidth?: string }).maxWidth === '85%'
    )
    expect(textIn(column)).toContain('a'.repeat(500))
    const text = column.find((n) => n.type === NativeText && textIn(n) === 'a'.repeat(500))
    expect(text.props.numberOfLines).toBeUndefined()
  })
})

describe('Send and the list', () => {
  const readingUp = (): void => {
    act(() =>
      (host('chat-list')[0]?.props.onScroll as (e: unknown) => void)({
        nativeEvent: {
          contentOffset: { y: 0 },
          contentSize: { height: 2000 },
          layoutMeasurement: { height: 400 }
        }
      })
    )
  }

  it('the bubble stands after the items, and the list follows as it is laid out', async () => {
    chat({ items: [{ kind: 'prompt', id: 'p1', text: 'earlier', cut: false }] })
    await render()
    readingUp()
    await send('fix it')
    const shown = textIn(host('chat-list')[0] as ReactTestInstance)
    expect(shown.indexOf('earlier')).toBeLessThan(shown.indexOf('fix it'))
    scrollToEnd.mockClear()
    act(() => (host('chat-list')[0]?.props.onContentSizeChange as () => void)())
    expect(scrollToEnd).toHaveBeenCalledTimes(1)
  })

  it.each(['onLayout', 'onContentSizeChange'])(
    '%s at the end goes there again on the next frame',
    async (event) => {
      await render()
      await send('fix it')
      await act(() => new Promise<void>((r) => requestAnimationFrame(() => r())))
      scrollToEnd.mockClear()
      await act(async () => {
        ;(host('chat-list')[0]?.props[event] as () => void)()
        expect(scrollToEnd).toHaveBeenCalledTimes(1)
        await new Promise((r) => requestAnimationFrame(r))
      })
      expect(scrollToEnd).toHaveBeenCalledTimes(2)
    }
  )

  it('a smaller viewport leaves a reader further up alone, on the next frame too', async () => {
    chat({ items: [{ kind: 'prompt', id: 'p1', text: 'earlier', cut: false }] })
    await render()
    readingUp()
    scrollToEnd.mockClear()
    await act(async () => {
      ;(host('chat-list')[0]?.props.onLayout as () => void)()
      await new Promise((r) => requestAnimationFrame(r))
    })
    expect(scrollToEnd).not.toHaveBeenCalled()
  })

  it('a prompt, a pending text and the lines under it keep the slack for their last word', async () => {
    const raw = (node: ReactTestInstance | string): string =>
      typeof node === 'string' ? node : node.children.map(raw).join('')
    chat({ items: [{ kind: 'prompt', id: 'p1', text: 'earlier', cut: false }] })
    await render()
    await send('fix it')
    await fail('input_has_draft')
    const list = raw(host('chat-list')[0] as ReactTestInstance)
    for (const text of ['earlier', 'fix it', WORDS.notSent, WORDS.draftInTerminal])
      expect(list).toContain(`${text} `)
    await send('and this')
    await fail('rpc_timeout')
    expect(raw(tail())).toContain(`${WORDS.mayHaveArrived} ${WORDS.tapToEdit} `)
  })

  it('a Send takes the New messages chip away', async () => {
    chat({ items: [{ kind: 'prompt', id: 'p1', text: 'earlier', cut: false }] })
    await render()
    readingUp()
    chat({ items: [{ kind: 'prompt', id: 'p2', text: 'newer', cut: false }] })
    expect(textIn(root())).toContain(WORDS.newMessages)
    await send('fix it')
    expect(textIn(root())).not.toContain(WORDS.newMessages)
  })

  it('a Send and a Try again scroll to the end; an answer does not', async () => {
    chat({ items: [{ kind: 'prompt', id: 'p1', text: 'earlier', cut: false }] })
    await render()
    readingUp()
    scrollToEnd.mockClear()
    await send('fix it')
    expect(scrollToEnd).toHaveBeenCalledTimes(1)
    readingUp()
    await fail('input_recent')
    expect(scrollToEnd).toHaveBeenCalledTimes(1)
    await press(retries()[0])
    expect(scrollToEnd).toHaveBeenCalledTimes(2)
  })
})
