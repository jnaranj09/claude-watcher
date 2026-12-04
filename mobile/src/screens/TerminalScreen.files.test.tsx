// The terminal's top bar and its offers (spec 2026-11-27-file-transfer §2 "Rules"): the Files icon
// shows while this terminal's list holds any offer, with a count badge only for open offers not yet
// saved; with no offer at all it is not drawn. Also: the compose box's Send stays disabled while
// the phone is not connected or the session has exited (no input can reach the terminal).
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FileOffer } from '@shared/remote/files'
import type { MainFrame, RemoteSession } from '@shared/remote/protocol'
import type { Client } from '../connection/client'
import { createFakeFilesNative } from '../connection/fakeFilesNative'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { useBoardStore } from './boardStore'
import { ClientProvider } from './ClientContext'
import { composeFor, useComposeStore } from './composeModel'
import { applyOffers, startDownload, useOffersStore } from './offersStore'
import { TerminalScreen } from './TerminalScreen'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('expo-clipboard', () => ({ setStringAsync: () => Promise.resolve(true) }))
vi.mock('expo-image-picker', () => ({}))
vi.mock('expo-document-picker', () => ({}))
vi.mock('expo-media-library/legacy', () => ({
  getPermissionsAsync: () => Promise.resolve({ granted: false })
}))
vi.mock('../connection/files', () => ({ uploadFile: vi.fn(), downloadOffer: vi.fn() }))

const T = 't1'
const session: RemoteSession = {
  id: 's1',
  sessionName: 'android-release',
  projectPath: '/p',
  status: 'Idle',
  column: 'idle',
  enteredColumnAt: 1,
  pid: 1,
  workspaceId: 'w',
  tagIds: [],
  terminalId: T
}

const offer = (n: number, over: Partial<FileOffer> = {}): FileOffer => ({
  id: n.toString(16).padStart(32, '0'),
  terminalId: T,
  name: `f${n}.txt`,
  size: 10,
  offeredAt: 1,
  state: 'open',
  ...over
})

let frames: ((f: MainFrame) => void)[] = []

async function render(): Promise<ReactTestRenderer> {
  const client = {
    send: () => undefined,
    onFrame: (l: (f: MainFrame) => void) => {
      frames.push(l)
      return () => undefined
    },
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

const filesIcon = (tree: ReactTestRenderer) =>
  tree.root.findAll((n) => String(n.type) === 'Pressable' && n.props.testID === 'files-from-claude')

const badge = (tree: ReactTestRenderer) =>
  tree.root.findAll(
    (n) => String(n.type) === 'View' && n.props.testID === 'files-from-claude-badge'
  )

beforeEach(() => {
  frames = []
  applyOffers([])
  useOffersStore.setState({ offers: [], downloads: {} })
  useComposeStore.setState({ boxes: {} })
  useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
  useBoardStore.getState().applySnapshot([session])
})

describe('TerminalScreen Files icon', () => {
  it('is absent when the terminal has no offer at all', async () => {
    applyOffers([offer(1, { terminalId: 'other' })])
    const tree = await render()
    expect(filesIcon(tree)).toHaveLength(0)
  })

  it('shows with a count badge of the open offers not yet saved', async () => {
    applyOffers([offer(1), offer(2), offer(3, { state: 'expired' })])
    const tree = await render()
    expect(filesIcon(tree)).toHaveLength(1)
    expect(filesIcon(tree)[0]?.props.accessibilityLabel).toBe('Files from Claude, 2')
    const count = badge(tree)
    expect(count).toHaveLength(1)
    expect(
      count[0]?.findAll((n) => String(n.type) === 'Text').map((n) => String(n.props.children))
    ).toEqual(['2'])
  })

  it('stays, with no badge, when every offer is saved (so Open is reachable)', async () => {
    const one = offer(1)
    applyOffers([one])
    await startDownload(
      one,
      () => Promise.resolve({ ok: true, contentUri: 'content://d/1' }),
      createFakeFilesNative()
    )
    const tree = await render()
    expect(filesIcon(tree)).toHaveLength(1)
    expect(filesIcon(tree)[0]?.props.accessibilityLabel).toBe('Files from Claude')
    expect(badge(tree)).toHaveLength(0)
  })

  it('appears when an offer arrives while the screen is open, and opens the sheet', async () => {
    const tree = await render()
    expect(filesIcon(tree)).toHaveLength(0)
    await act(async () => applyOffers([offer(1)]))
    expect(filesIcon(tree)).toHaveLength(1)
    await act(async () => filesIcon(tree)[0]?.props.onPress())
    const sheet = tree.root.findAll(
      (n) => n.props.accessibilityLabel === 'Files from Claude' && n.props.accessibilityViewIsModal
    )
    expect(sheet.length).toBeGreaterThan(0)
  })
})

describe('TerminalScreen compose box without input', () => {
  const pending = (): void => {
    const box = composeFor(T)
    box.add({ id: 'a', name: 'x.png', size: 1 })
    box.done('a', '/up/x.png')
  }
  const send = (tree: ReactTestRenderer) =>
    tree.root.find((n) => String(n.type) === 'Pressable' && n.props.testID === 'compose-send')

  it.each([['noAnswer'], ['connecting']] as const)(
    'keeps Send disabled while the phone is %s',
    async (state) => {
      useConnectionStore.setState({ state })
      pending()
      const tree = await render()
      expect(send(tree).props.disabled).toBe(true)
    }
  )

  it('keeps Send disabled after the session exited', async () => {
    pending()
    const tree = await render()
    expect(send(tree).props.disabled).toBe(false)
    await act(async () =>
      frames.forEach((l) => l({ type: 'terminal.exit', terminalId: T, exitCode: 0 }))
    )
    expect(send(tree).props.disabled).toBe(true)
  })
})
