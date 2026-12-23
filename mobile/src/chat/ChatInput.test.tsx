// The Chat message box (spec 2026-12-22 "Phone", "Texts"): when Send is off, what a refused text
// offers, and the line that takes the field's place while claude waits for an answer.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RemoteSession } from '@shared/remote/protocol'
import type { Client } from '../connection/client'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { WORDS } from '../copy'
import { useBoardStore } from '../screens/boardStore'
import { ClientProvider } from '../screens/ClientContext'
import { ChatInput } from './ChatInput'
import { useChatInputStore } from './chatInputStore'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const clipboard = vi.hoisted(() => vi.fn<(text: string) => Promise<boolean>>())
vi.mock('expo-clipboard', () => ({ setStringAsync: clipboard }))

const T = 't1'
const card = (status: string): RemoteSession => ({
  id: '0f170000-0000-4000-8000-0000000000a1',
  sessionName: 'fix-auth',
  projectPath: '/p',
  status,
  column: status === 'NeedsPermission' ? 'needs-you' : 'idle',
  enteredColumnAt: 1,
  pid: 1,
  workspaceId: 'w',
  tagIds: [],
  terminalId: T
})

const request = vi.fn(() => new Promise<unknown>(() => undefined))
const onTerminal = vi.fn()
let tree: ReactTestRenderer | undefined

async function render(): Promise<ReactTestRenderer> {
  await act(async () => {
    tree = create(
      <ClientProvider value={{ request } as unknown as Client}>
        <ChatInput terminalId={T} onTerminal={onTerminal} />
      </ClientProvider>
    )
  })
  return tree as ReactTestRenderer
}
const textIn = (node: ReactTestInstance | string): string =>
  typeof node === 'string' ? node : node.children.map(textIn).join('')
const buttons = (t: ReactTestRenderer, label: string): ReactTestInstance[] =>
  t.root.findAll((n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === label)
const sendButton = (t: ReactTestRenderer): ReactTestInstance =>
  buttons(t, WORDS.send)[0] as ReactTestInstance
const fields = (t: ReactTestRenderer): ReactTestInstance[] =>
  t.root.findAll((n) => String(n.type) === 'TextInput')
const press = (node: ReactTestInstance): Promise<void> =>
  act(async () => (node.props.onPress as () => void)())
const type = (t: ReactTestRenderer, text: string): void => {
  act(() => (fields(t)[0]?.props.onChangeText as (v: string) => void)(text))
}

beforeEach(() => {
  request.mockClear()
  onTerminal.mockClear()
  clipboard.mockReset().mockResolvedValue(true)
  useChatInputStore.setState({ entries: {} })
  useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
  useBoardStore.getState().applySnapshot([card('WaitingForInput')])
})
afterEach(() => {
  if (tree !== undefined) act(() => tree?.unmount())
  tree = undefined
})

describe('ChatInput', () => {
  it('a field named Message, up to 4 rows, and Send', async () => {
    const t = await render()
    expect(fields(t)[0]?.props.accessibilityLabel).toBe(WORDS.message)
    expect(fields(t)[0]?.props.multiline).toBe(true)
    const style = fields(t)[0]?.props.style as { maxHeight: number }
    // 4 rows of 24, 16 above and below, and the border.
    expect(style.maxHeight).toBe(130)
    expect(sendButton(t)).toBeDefined()
  })

  it('Send is off for an empty or blank box, and no reason shows', async () => {
    const t = await render()
    expect(sendButton(t).props.disabled).toBe(true)
    type(t, '   ')
    expect(sendButton(t).props.disabled).toBe(true)
    expect(textIn(t.root)).not.toContain(WORDS.sendInTerminal)
  })

  it('a text goes once: Send is busy and off while sending', async () => {
    const t = await render()
    type(t, 'fix it')
    expect(sendButton(t).props.disabled).toBe(false)
    await press(sendButton(t))
    expect(request).toHaveBeenCalledTimes(1)
    expect(request).toHaveBeenCalledWith('chat.send', { body: { terminalId: T, text: 'fix it' } })
    expect(sendButton(t).props.disabled).toBe(true)
    expect(sendButton(t).props.accessibilityState).toEqual({ disabled: true, busy: true })
  })

  it('offline: Send is off and the field stays editable', async () => {
    useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connecting' })
    const t = await render()
    type(t, 'fix it')
    expect(sendButton(t).props.disabled).toBe(true)
    expect(fields(t)[0]?.props.editable).toBe(true)
    expect(fields(t)[0]?.props.value).toBe('fix it')
  })

  it.each([
    ['too long', 'a'.repeat(501), WORDS.tooLongForChat],
    ['a leading !', '!ls', WORDS.sendInTerminal]
  ])('%s: Send off, the reason with Copy and Terminal', async (_n, text, reason) => {
    const t = await render()
    type(t, text)
    expect(sendButton(t).props.disabled).toBe(true)
    expect(textIn(t.root)).toContain(reason)
    await press(buttons(t, WORDS.copy)[0] as ReactTestInstance)
    expect(clipboard).toHaveBeenCalledWith(text)
    await press(buttons(t, WORDS.terminal)[0] as ReactTestInstance)
    expect(onTerminal).toHaveBeenCalledTimes(1)
  })

  it('a copy the clipboard refuses says so', async () => {
    clipboard.mockResolvedValueOnce(false)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const t = await render()
    type(t, '!ls')
    await press(buttons(t, WORDS.copy)[0] as ReactTestInstance)
    expect(textIn(t.root)).toContain(WORDS.couldNotCopy)
    await press(buttons(t, WORDS.copy)[0] as ReactTestInstance)
    expect(textIn(t.root)).not.toContain(WORDS.couldNotCopy)
  })

  it('an edit ends the failed copy line', async () => {
    clipboard.mockResolvedValueOnce(false)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const t = await render()
    type(t, '!ls')
    await press(buttons(t, WORDS.copy)[0] as ReactTestInstance)
    type(t, '!ls -a')
    expect(textIn(t.root)).not.toContain(WORDS.couldNotCopy)
    expect(textIn(t.root)).toContain(WORDS.sendInTerminal)
  })

  it('Send is centred on a one-row field of the height the platform gives it', async () => {
    const t = await render()
    const probe = t.root.find((n) => String(n.type) === 'Text' && n.props.onLayout !== undefined)
    act(() =>
      (probe.props.onLayout as (e: unknown) => void)({ nativeEvent: { layout: { height: 40 } } })
    )
    const box = t.root.find((n) => n.props.testID === 'chat-send-box' && typeof n.type === 'string')
    // 40 of text, 16 above and below, and the border.
    expect(box.props.style).toEqual({ height: 74, justifyContent: 'center' })
  })

  it('the problem line is under the whole row, so Send stays level with the field', async () => {
    const t = await render()
    type(t, '!ls')
    const row = t.root.find(
      (n) => n.props.testID === 'chat-input-row' && typeof n.type === 'string'
    )
    expect(textIn(row)).not.toContain(WORDS.sendInTerminal)
    expect(row.findAll((n) => String(n.type) === 'TextInput')).toHaveLength(1)
  })

  it.each([
    ['an empty box', '', WORDS.answerClaudeFirst],
    ['a kept text', 'fix it', WORDS.answerClaudeFirstKept]
  ])('NeedsPermission with %s: no field, one line', async (_n, text, line) => {
    useChatInputStore.getState().setText(T, text)
    useBoardStore.getState().applySnapshot([card('NeedsPermission')])
    const t = await render()
    expect(fields(t)).toEqual([])
    expect(buttons(t, WORDS.send)).toEqual([])
    expect(textIn(t.root)).toBe(line)
  })

  it('the text is back after the answer', async () => {
    useChatInputStore.getState().setText(T, 'fix it')
    useBoardStore.getState().applySnapshot([card('NeedsPermission')])
    const t = await render()
    act(() => useBoardStore.getState().applySnapshot([card('Working')]))
    expect(fields(t)[0]?.props.value).toBe('fix it')
  })
})
