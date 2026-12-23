// Stop beside the status row (spec 2026-12-22 "Phone", "Texts"): only while connected and Working,
// busy until the card leaves Working or 2 s pass, and what an answer says.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RemoteSession } from '@shared/remote/protocol'
import type { Client } from '../connection/client'
import { RpcError, type RpcFailureCode } from '../connection/rpc'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { WORDS } from '../copy'
import { useBoardStore } from '../screens/boardStore'
import { ClientProvider } from '../screens/ClientContext'
import { STOP_ARM_MS, STOP_BUSY_MS, StopButton } from './StopButton'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const T = 't1'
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

let answer: { ok: () => void; fail: (code: RpcFailureCode) => void }
const request = vi.fn(
  () =>
    new Promise<unknown>((resolve, reject) => {
      answer = {
        ok: () => resolve({ stopped: true }),
        fail: (code) => reject(new RpcError(code, null))
      }
    })
)
const onStop = vi.fn()
const onResult = vi.fn()
let tree: ReactTestRenderer | undefined

async function render(): Promise<ReactTestRenderer> {
  await act(async () => {
    tree = create(
      <ClientProvider value={{ request } as unknown as Client}>
        <StopButton terminalId={T} onStop={onStop} onResult={onResult} />
      </ClientProvider>
    )
  })
  return tree as ReactTestRenderer
}
const stops = (t: ReactTestRenderer): ReactTestInstance[] =>
  t.root.findAll((n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === WORDS.stop)
const stop = (t: ReactTestRenderer): ReactTestInstance => stops(t)[0] as ReactTestInstance
const press = (t: ReactTestRenderer): Promise<void> =>
  act(async () => (stop(t).props.onPress as () => void)())
const busy = (t: ReactTestRenderer): boolean =>
  (stop(t).props.accessibilityState as { busy: boolean }).busy
const pass = (ms: number): Promise<void> => act(async () => void vi.advanceTimersByTime(ms))

beforeEach(() => {
  vi.useFakeTimers()
  request.mockClear()
  onStop.mockClear()
  onResult.mockClear()
  useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
  useBoardStore.getState().applySnapshot([card('Working')])
})
afterEach(() => {
  if (tree !== undefined) act(() => tree?.unmount())
  tree = undefined
  vi.useRealTimers()
})

describe('StopButton', () => {
  it('shows only while the card is Working', async () => {
    const t = await render()
    expect(stops(t)).toHaveLength(1)
    for (const status of ['WaitingForInput', 'NeedsPermission', 'Connecting']) {
      board(status)
      expect(stops(t)).toEqual([])
    }
  })

  it('shows nothing while not connected', async () => {
    useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connecting' })
    expect(stops(await render())).toEqual([])
  })

  it('a tap sends chat.stop and is busy for 2 s while the card stays Working', async () => {
    expect(STOP_BUSY_MS).toBe(2000)
    const t = await render()
    await press(t)
    expect(request).toHaveBeenCalledWith('chat.stop', { body: { terminalId: T } })
    expect(onStop).toHaveBeenCalledTimes(1)
    expect(busy(t)).toBe(true)
    await act(async () => answer.ok())
    await pass(STOP_BUSY_MS - 1)
    expect(busy(t)).toBe(true)
    expect(onResult).not.toHaveBeenCalled()
    await pass(1)
    expect(busy(t)).toBe(false)
    expect(onResult.mock.calls).toEqual([[{ kind: 'plain', text: WORDS.stoppedNextStarted }]])
  })

  it('leaving Working ends busy, and nothing is said', async () => {
    const t = await render()
    await press(t)
    await act(async () => answer.ok())
    board('WaitingForInput')
    await pass(STOP_BUSY_MS)
    expect(onResult).not.toHaveBeenCalled()
    board('Working')
    expect(busy(t)).toBe(false)
  })

  it('busy ends when the card leaves Working, even if it is back within the 2 s', async () => {
    const t = await render()
    await press(t)
    board('WaitingForInput')
    board('Working')
    expect(busy(t)).toBe(false)
  })

  it('an ok that lands after the 2 s still says the next message started', async () => {
    const t = await render()
    await press(t)
    await pass(STOP_BUSY_MS)
    expect(onResult).not.toHaveBeenCalled()
    await act(async () => answer.ok())
    expect(onResult).toHaveBeenCalledWith({ kind: 'plain', text: WORDS.stoppedNextStarted })
    expect(busy(t)).toBe(false)
  })

  it.each<[RpcFailureCode, string, boolean]>([
    ['stop_menu_open', WORDS.stopMenuOpen, true],
    ['stop_recent', WORDS.stopFailedRetry, false],
    ['internal', WORDS.stopFailed, false],
    ['rpc_timeout', WORDS.stopFailed, false]
  ])('%s says its line, at once and only once', async (code, line, terminal) => {
    const t = await render()
    await press(t)
    await act(async () => answer.fail(code))
    expect(onResult.mock.calls).toEqual([[{ kind: 'failed', line: { line, terminal } }]])
    await pass(STOP_BUSY_MS)
    expect(onResult).toHaveBeenCalledTimes(1)
  })

  it('not_working says nothing', async () => {
    const t = await render()
    await press(t)
    await act(async () => answer.fail('not_working'))
    await pass(STOP_BUSY_MS)
    expect(onResult).not.toHaveBeenCalled()
  })

  it('a refusal that lands after unmount says nothing', async () => {
    const t = await render()
    await press(t)
    act(() => t.unmount())
    tree = undefined
    await act(async () => answer.fail('internal'))
    expect(onResult).not.toHaveBeenCalled()
  })

  it('the answer of an older tap says nothing', async () => {
    const t = await render()
    await press(t)
    const first = answer
    await pass(STOP_BUSY_MS)
    await press(t)
    await act(async () => first.fail('internal'))
    expect(onResult).not.toHaveBeenCalled()
  })

  it('an older ok that lands after a second tap changes nothing', async () => {
    const t = await render()
    await press(t)
    const first = answer
    await pass(STOP_BUSY_MS)
    await press(t)
    await act(async () => first.ok())
    expect(onResult).not.toHaveBeenCalled()
    expect(busy(t)).toBe(true)
  })

  it('does nothing for 600 ms after it appears because the card turned Working, and looks normal', async () => {
    expect(STOP_ARM_MS).toBe(600)
    board('NeedsPermission')
    const t = await render()
    board('Working')
    await press(t)
    await pass(STOP_ARM_MS - 1)
    await press(t)
    expect(request).not.toHaveBeenCalled()
    expect(onStop).not.toHaveBeenCalled()
    expect(busy(t)).toBe(false)
    expect(stops(t)[0]?.props.accessibilityState).not.toMatchObject({ disabled: true })
    await pass(1)
    await press(t)
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('waits again when the card comes back to Working', async () => {
    const t = await render()
    board('NeedsPermission')
    board('Working')
    await press(t)
    expect(request).not.toHaveBeenCalled()
    await pass(STOP_ARM_MS)
    await press(t)
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('on a screen opened while the card is Working it works at once', async () => {
    const t = await render()
    await press(t)
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('unmounted: the timer is cleared and nothing is said', async () => {
    const t = await render()
    await press(t)
    await act(async () => answer.ok())
    act(() => t.unmount())
    tree = undefined
    expect(vi.getTimerCount()).toBe(0)
    expect(onResult).not.toHaveBeenCalled()
  })
})
