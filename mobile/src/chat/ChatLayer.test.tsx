// The Chat layer (spec 2026-12-23 "Phone"): the notice is Stop's result only; Stop is in the
// message box; its own keyboard room.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { Text as NativeText } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RemoteSession } from '@shared/remote/protocol'
import type { Client } from '../connection/client'
import { RpcError } from '../connection/rpc'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { WORDS } from '../copy'
import { useBoardStore } from '../screens/boardStore'
import { ClientProvider } from '../screens/ClientContext'
import { showKeyboard } from '../ui/testing/reactNativeStub'
import { bindChat } from './chatBinding'
import { useChatInputStore } from './chatInputStore'
import { chatKey, useChatStore } from './chatStore'
import { ChatLayer } from './ChatLayer'
import { STOP_BUSY_MS } from './StopButton'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('expo-clipboard', () => ({ setStringAsync: () => Promise.resolve(true) }))

const T = 't1'
const target = { kind: 'live', terminalId: T } as const
const card = (status: string, column: RemoteSession['column']): RemoteSession => ({
  id: '0f170000-0000-4000-8000-0000000000a1',
  sessionName: 'fix-auth',
  projectPath: '/p',
  status,
  column,
  enteredColumnAt: 1,
  pid: 1,
  workspaceId: 'w',
  tagIds: [],
  terminalId: T
})
const idle = card('WaitingForInput', 'idle')
const working = card('Working', 'working')

type Call = {
  command: string
  ok: () => void
  fail: (code: 'input_has_draft' | 'internal' | 'rpc_timeout') => void
}
let calls: Call[]
const client = {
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
/** Where the layer sits in the window, as `measureInWindow` reports it. */
let rect: { y: number; height: number }

async function render(exitPanel: React.JSX.Element | null = null): Promise<ReactTestRenderer> {
  await act(async () => {
    tree = create(
      <ClientProvider value={client}>
        <ChatLayer terminalId={T} target={target} exitPanel={exitPanel} />
      </ClientProvider>,
      {
        createNodeMock: (e) =>
          (e.props as { testID?: string }).testID === 'chat-layer'
            ? {
                measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) =>
                  cb(0, rect.y, 400, rect.height)
              }
            : null
      }
    )
  })
  return tree as ReactTestRenderer
}
const textIn = (node: ReactTestInstance | string): string =>
  typeof node === 'string' ? node : node.children.map(textIn).join('')
const host = (t: ReactTestRenderer, testID: string): ReactTestInstance[] =>
  t.root.findAll((n) => typeof n.type === 'string' && n.props.testID === testID)
const buttons = (t: ReactTestRenderer, label: string): ReactTestInstance[] =>
  t.root.findAll((n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === label)
const press = (t: ReactTestRenderer, label: string): Promise<void> =>
  act(async () => (buttons(t, label)[0]?.props.onPress as () => void)())
const notice = (t: ReactTestRenderer): string => host(t, 'chat-notice').map(textIn).join('|')
const send = async (t: ReactTestRenderer, text: string): Promise<void> => {
  act(() => useChatInputStore.getState().setText(T, text))
  await press(t, WORDS.send)
}
const last = (command: string): Call => calls.findLast((c) => c.command === command) as Call
const answer = (call: () => void): Promise<void> => act(async () => call())
const board = (c: RemoteSession): void => {
  act(() => useBoardStore.getState().applySnapshot([c]))
}

beforeEach(() => {
  calls = []
  rect = { y: 120, height: 600 }
  useChatInputStore.setState({ entries: {} })
  useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
  useBoardStore.getState().applySnapshot([idle])
})
afterEach(() => {
  if (tree !== undefined) act(() => tree?.unmount())
  tree = undefined
  act(() => showKeyboard(false))
  vi.useRealTimers()
})

describe('ChatLayer notice', () => {
  it('a Send leaves the notice; a new Stop clears it, and its result then shows', async () => {
    vi.useFakeTimers()
    board(working)
    const t = await render()
    await press(t, WORDS.stop)
    await answer(() => last('chat.stop').fail('internal'))
    await send(t, 'fix it')
    await answer(() => last('chat.send').fail('input_has_draft'))
    expect(notice(t)).toBe(`!${WORDS.stopFailed}`)
    await act(async () => void vi.advanceTimersByTime(STOP_BUSY_MS))
    await press(t, WORDS.stop)
    expect(notice(t)).toBe('')
    await answer(() => last('chat.stop').fail('rpc_timeout'))
    expect(notice(t)).toBe(`!${WORDS.stopFailed}`)
  })

  it('a Stop that fails while a Send is out, then the Send is refused: both show', async () => {
    const link = { request: () => new Promise(() => undefined), onFrame: () => () => undefined }
    act(() => useChatStore.getState().open(chatKey(target), target, link as unknown as Client))
    board(working)
    const t = await render()
    await send(t, 'fix it')
    await press(t, WORDS.stop)
    await answer(() => last('chat.stop').fail('internal'))
    expect(notice(t)).toContain(WORDS.stopFailed)
    await answer(() => last('chat.send').fail('input_has_draft'))
    expect(textIn(t.root)).toContain(WORDS.draftInTerminal)
    expect(notice(t)).toContain(WORDS.stopFailed)
    act(() => useChatStore.getState().close(chatKey(target)))
  })

  it('the first page of the conversation leaves a failed Stop line', async () => {
    const key = chatKey(target)
    const link = { request: () => new Promise(() => undefined), onFrame: () => () => undefined }
    const unbind = bindChat(link as unknown as Client)
    act(() => useChatStore.getState().open(key, target, link as unknown as Client))
    board(working)
    const t = await render()
    await send(t, 'fix it')
    await answer(last('chat.send').ok)
    await press(t, WORDS.stop)
    await answer(() => last('chat.stop').fail('internal'))
    act(() =>
      useChatStore.setState((s) => {
        const entry = s.entries[key]
        if (entry === undefined) throw new Error('no chat entry')
        const items = [{ kind: 'prompt' as const, id: 'p1', text: 'other', cut: false }]
        const landed = { ...entry, sessionId: 's1', items, landed: entry.landed + 1 }
        return { entries: { ...s.entries, [key]: landed } }
      })
    )
    expect(useChatInputStore.getState().entries[T]?.pending[0]?.after).toBe('p1')
    expect(notice(t)).toContain(WORDS.stopFailed)
    unbind()
    act(() => useChatStore.getState().close(key))
  })

  it('a Stop failure that lands after a later Send result shows', async () => {
    board(working)
    const t = await render()
    await press(t, WORDS.stop)
    await send(t, 'fix it')
    await answer(last('chat.send').ok)
    await answer(() => last('chat.stop').fail('internal'))
    expect(notice(t)).toContain(WORDS.stopFailed)
  })

  it('an edit after a Stop result does not bring the older Send result back', async () => {
    board(working)
    const t = await render()
    await send(t, 'fix it')
    await answer(() => last('chat.send').fail('input_has_draft'))
    await press(t, WORDS.stop)
    await answer(() => last('chat.stop').fail('internal'))
    act(() => useChatInputStore.getState().setText(T, 'fix it now'))
    expect(notice(t)).toContain(WORDS.stopFailed)
  })

  it('a failed Stop line ends when the card leaves Working, and nothing older returns', async () => {
    board(working)
    const t = await render()
    await send(t, 'fix it')
    await answer(() => last('chat.send').fail('input_has_draft'))
    await press(t, WORDS.stop)
    await answer(() => last('chat.stop').fail('internal'))
    board(idle)
    expect(notice(t)).toBe('')
  })

  it('the next message line ends when the card leaves Working', async () => {
    vi.useFakeTimers()
    board(working)
    const t = await render()
    await press(t, WORDS.stop)
    await answer(last('chat.stop').ok)
    await act(async () => void vi.advanceTimersByTime(STOP_BUSY_MS))
    board(idle)
    expect(notice(t)).toBe('')
    board(working)
    expect(notice(t)).toBe('')
  })

  it('a Stop failure that lands after the card left Working still shows', async () => {
    board(working)
    const t = await render()
    await press(t, WORDS.stop)
    board(idle)
    await answer(() => last('chat.stop').fail('internal'))
    expect(notice(t)).toContain(WORDS.stopFailed)
  })

  it('still Working 2 s after an ok Stop: the next message line, politely', async () => {
    vi.useFakeTimers()
    board(working)
    const t = await render()
    await press(t, WORDS.stop)
    await answer(last('chat.stop').ok)
    await act(async () => void vi.advanceTimersByTime(STOP_BUSY_MS))
    expect(notice(t)).toBe(WORDS.stoppedNextStarted)
  })

  it('takes at most a third of the layer, scrolls inside, and a tap works with the keyboard open', async () => {
    const t = await render()
    const box = host(t, 'chat-notice')[0] as ReactTestInstance
    expect(box.type as unknown).toBe('ScrollView')
    expect(box.props.style).toMatchObject({ maxHeight: '33%', flexGrow: 0 })
    expect(box.props.keyboardShouldPersistTaps).toBe('handled')
  })
})

describe('ChatLayer parts', () => {
  it('Stop is in the message box, left of Send', async () => {
    board(working)
    const t = await render()
    const actions = host(t, 'chat-box-actions')[0] as ReactTestInstance
    const names = actions
      .findAll((n) => String(n.type) === 'Pressable')
      .map((n) => n.props.accessibilityLabel as string)
    expect(names).toEqual([WORDS.stop, WORDS.send])
  })

  it('Stop stays mounted while the box says its note, so that it still arms late', async () => {
    board(card('NeedsPermission', 'needs-you'))
    const t = await render()
    board(working)
    await press(t, WORDS.stop)
    expect(calls).toEqual([])
  })

  it('the exit panel takes the place of the box and its buttons', async () => {
    board(working)
    const t = await render(<NativeText>gone</NativeText>)
    expect(textIn(t.root)).toContain('gone')
    expect(buttons(t, WORDS.stop)).toEqual([])
    expect(t.root.findAll((n) => String(n.type) === 'TextInput')).toEqual([])
  })
})

describe('ChatLayer field height', () => {
  it('the message field takes at most a third of what the keyboard leaves', async () => {
    const t = await render()
    const body = host(t, 'chat-body')[0] as ReactTestInstance
    act(() =>
      (body.props.onLayout as (e: unknown) => void)({ nativeEvent: { layout: { height: 270 } } })
    )
    const field = t.root.find((n) => String(n.type) === 'TextInput')
    // A third of 270 for the text, and 12 above and below to reach the touch target.
    expect((field.props.style as { maxHeight: number }).maxHeight).toBe(114)
  })
})

describe('ChatLayer keyboard room', () => {
  const layerOf = (t: ReactTestRenderer): ReactTestInstance =>
    host(t, 'chat-layer')[0] as ReactTestInstance
  const room = (t: ReactTestRenderer): unknown =>
    (layerOf(t).props.style as { paddingBottom: number }).paddingBottom
  const layout = (t: ReactTestRenderer): void => {
    act(() => (layerOf(t).props.onLayout as () => void)())
  }
  const keyboard = (open: boolean, screenY?: number): void => {
    act(() => showKeyboard(open, screenY))
  }

  it('is what the keyboard covers of the layer, and 0 while it is closed', async () => {
    const t = await render()
    layout(t)
    expect(room(t)).toBe(0)
    keyboard(true, 500)
    expect(room(t)).toBe(220)
    keyboard(true, 420)
    expect(room(t)).toBe(300)
    keyboard(true, 800)
    expect(room(t)).toBe(0)
    keyboard(false)
    expect(room(t)).toBe(0)
  })

  it('follows the layer when the connection banner comes and goes with the keyboard open', async () => {
    const t = await render()
    layout(t)
    keyboard(true, 500)
    // The banner pushes the top down; the bottom stays.
    rect = { y: 180, height: 540 }
    layout(t)
    expect(room(t)).toBe(220)
    rect = { y: 120, height: 600 }
    layout(t)
    expect(room(t)).toBe(220)
    // A layer whose bottom moved.
    rect = { y: 120, height: 560 }
    layout(t)
    expect(room(t)).toBe(180)
  })

  it('is padding inside the layer, which keeps its own bottom; RN avoiding view is not used', async () => {
    const t = await render()
    layout(t)
    keyboard(true, 500)
    expect(layerOf(t).props.style).toMatchObject({ position: 'absolute', bottom: 0 })
    expect(t.root.findAll((n) => String(n.type) === 'KeyboardAvoidingView')).toEqual([])
  })
})
