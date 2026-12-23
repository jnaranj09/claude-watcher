// The compose box on the terminal screen (spec 2026-11-27-file-transfer §1, mockup D): Send types
// the message and then Enter as two input frames through the raw send, so a latched Alt never
// reaches the message and stays latched; the box empties after. It is not drawn when empty. Send
// waits while a menu is open (`NeedsPermission`, `AskUserQuestion` included) and says so; a Needs
// you card only waiting for a reply keeps Send enabled.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RemoteSession } from '@shared/remote/protocol'
import type { Client } from '../connection/client'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { useBoardStore } from './boardStore'
import { ClientProvider } from './ClientContext'
import { composeFor, useComposeStore } from './composeModel'
import { useNavStore } from './navStore'
import { TerminalScreen } from './TerminalScreen'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('expo-clipboard', () => ({ setStringAsync: () => Promise.resolve(true) }))
vi.mock('expo-image-picker', () => ({}))
vi.mock('expo-document-picker', () => ({}))
vi.mock('expo-media-library/legacy', () => ({
  getPermissionsAsync: () => Promise.resolve({ granted: false })
}))
vi.mock('../connection/files', () => ({ uploadFile: vi.fn() }))

const T = 't1'
const card = (over: Partial<RemoteSession>): RemoteSession => ({
  id: 's1',
  sessionName: 'fix-auth',
  projectPath: '/p',
  status: 'YourTurn',
  column: 'needs-you',
  enteredColumnAt: 1,
  pid: 1,
  workspaceId: 'w',
  tagIds: [],
  terminalId: T,
  ...over
})

let sent: unknown[] = []

async function render(): Promise<ReactTestRenderer> {
  const client = {
    send: (frame: unknown) => sent.push(frame),
    onFrame: () => () => undefined,
    request: vi.fn(() => Promise.resolve([]))
  } as unknown as Client
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(
      <ClientProvider value={client}>
        <TerminalScreen terminalId={T} />
      </ClientProvider>
    )
  })
  return tree as ReactTestRenderer
}

const inputs = (): unknown[] =>
  sent.flatMap((f) => {
    const frame = f as { type: string; data?: string }
    return frame.type === 'input' ? [frame.data] : []
  })

const pressable = (tree: ReactTestRenderer, label: string) =>
  tree.root.find((n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === label)

const texts = (tree: ReactTestRenderer): string[] =>
  tree.root.findAll((n) => String(n.type) === 'Text').map((n) => [n.props.children].flat().join(''))

const sendButton = (tree: ReactTestRenderer) => pressable(tree, 'Send')

function pendingDone(): void {
  const box = composeFor(T)
  box.add({ id: 'a', name: 'x.png', size: 1 })
  box.done('a', '/up/x.png')
  box.setText('look')
}

beforeEach(() => {
  sent = []
  useNavStore.getState().setMode(T, 'terminal')
  useComposeStore.setState({ boxes: {} })
  useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
  useBoardStore.getState().applySnapshot([card({})])
})

describe('TerminalScreen compose box', () => {
  it('is not drawn when the box is empty', async () => {
    const tree = await render()
    expect(tree.root.findAll((n) => n.props.testID === 'compose-box')).toHaveLength(0)
  })

  it('offers Attach in the top bar', async () => {
    const tree = await render()
    expect(pressable(tree, 'Attach')).toBeDefined()
  })

  it('Send types the message, then Enter, as two input frames, then empties the box', async () => {
    pendingDone()
    const tree = await render()
    await act(async () => sendButton(tree).props.onPress())
    expect(inputs()).toEqual(['/up/x.png look', '\r'])
    expect(composeFor(T).items).toEqual([])
    expect(tree.root.findAll((n) => n.props.testID === 'compose-box')).toHaveLength(0)
  })

  it('with Alt latched the frames are exactly the message and Enter, and Alt stays latched', async () => {
    pendingDone()
    const tree = await render()
    await act(async () => pressable(tree, 'Alt').props.onPress())
    expect(pressable(tree, 'Alt').props.accessibilityState.selected).toBe(true)
    await act(async () => sendButton(tree).props.onPress())
    expect(inputs()).toEqual(['/up/x.png look', '\r'])
    expect(pressable(tree, 'Alt').props.accessibilityState.selected).toBe(true)
  })

  it.each([['Bash'], ['AskUserQuestion']])(
    'while NeedsPermission (%s) Send is disabled with the hint',
    async (tool) => {
      useBoardStore
        .getState()
        .applySnapshot([card({ status: 'NeedsPermission', pendingToolName: tool })])
      pendingDone()
      const tree = await render()
      expect(sendButton(tree).props.disabled).toBe(true)
      expect(texts(tree)).toContain('Answer Claude first.')
    }
  )

  it.each([['NeedsAttention'], ['YourTurn']] as const)(
    'a %s card keeps Send enabled, with no hint',
    async (status) => {
      useBoardStore.getState().applySnapshot([card({ status })])
      pendingDone()
      const tree = await render()
      expect(sendButton(tree).props.disabled).toBe(false)
      expect(texts(tree)).not.toContain('Answer Claude first.')
    }
  )

  it('Send enables again when the status leaves NeedsPermission', async () => {
    useBoardStore.getState().applySnapshot([card({ status: 'NeedsPermission' })])
    pendingDone()
    const tree = await render()
    expect(sendButton(tree).props.disabled).toBe(true)
    await act(async () => {
      useBoardStore.getState().applySnapshot([card({ status: 'Working', column: 'working' })])
    })
    expect(sendButton(tree).props.disabled).toBe(false)
  })

  it('Send waits while an upload runs, and shows its progress and lock line', async () => {
    const box = composeFor(T)
    box.add({ id: 'a', name: 'crash.pdf', size: 20 * 1024 * 1024 })
    box.progress('a', 12 * 1024 * 1024, 20 * 1024 * 1024)
    const tree = await render()
    expect(sendButton(tree).props.disabled).toBe(true)
    expect(texts(tree)).toEqual(
      expect.arrayContaining([
        'crash.pdf',
        '12 of 20 MB',
        'Uploading…',
        'The path stays here until you tap Send.'
      ])
    )
  })

  it('a failed upload shows its line', async () => {
    const box = composeFor(T)
    box.add({ id: 'a', name: 'big.mov', size: 1 })
    box.fail('a', 'too_large')
    const tree = await render()
    expect(texts(tree)).toContain('The file is too large (50 MB max).')
  })

  it('the ✕ empties the box and sends nothing', async () => {
    pendingDone()
    const tree = await render()
    await act(async () => pressable(tree, 'Cancel').props.onPress())
    expect(inputs()).toEqual([])
    expect(composeFor(T).items).toEqual([])
  })
})
