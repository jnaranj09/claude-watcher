// A launch that succeeds fires one Success notification haptic after `launchSession` resolves
// (phone-motion D6), also under reduced motion; a rejected launch fires nothing.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Client } from '../connection/client'
import { ClientProvider } from './ClientContext'
import { LaunchSheet } from './LaunchSheet'
import { calls, reset as resetHaptics } from '../ui/testing/hapticsStub'
import { reset as resetMotion, setReducedMotion } from '../ui/testing/reanimatedStub'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

beforeEach(() => {
  resetHaptics()
  resetMotion()
})

const template = {
  id: 't1',
  name: 'Review',
  cwd: '/p',
  model: null,
  permissionMode: null,
  effort: null,
  workspaceId: null,
  initialPrompt: null,
  params: [],
  promptBroken: false,
  promptVersion: '0123456789abcdef'
}

async function open(
  launch: () => Promise<unknown>,
  onLaunched: (id: string) => void
): Promise<ReactTestRenderer> {
  const request = vi.fn((command: string) => {
    if (command === 'templates.list') return Promise.resolve([template])
    if (command === 'folders.recent') return Promise.resolve({ folders: [] })
    return launch()
  })
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(
      <ClientProvider value={{ request } as unknown as Client}>
        <LaunchSheet visible onClose={vi.fn()} onLaunched={onLaunched} />
      </ClientProvider>
    )
  })
  return tree as ReactTestRenderer
}

const launch = async (tree: ReactTestRenderer): Promise<void> => {
  const field = tree.root.findAll((n) => n.props.onChangeText !== undefined)[0]
  await act(async () => {
    ;(field?.props.onChangeText as (t: string) => void)('my session')
  })
  const node = tree.root.findAll(
    (n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === 'Launch'
  )[0]
  await act(async () => {
    ;(node?.props.onPress as () => void)()
  })
}

describe('LaunchSheet haptics', () => {
  it('fires one Success after the launch resolves', async () => {
    const onLaunched = vi.fn()
    const tree = await open(() => Promise.resolve({ terminalId: 'x1' }), onLaunched)
    expect(calls).toEqual([])
    await launch(tree)
    expect(onLaunched).toHaveBeenCalledTimes(1)
    expect(calls).toEqual([{ fn: 'notificationAsync', arg: 'success' }])
  })

  it('fires it under reduced motion too', async () => {
    setReducedMotion(true)
    const tree = await open(() => Promise.resolve({ terminalId: 'x1' }), vi.fn())
    await launch(tree)
    expect(calls).toEqual([{ fn: 'notificationAsync', arg: 'success' }])
  })

  it('fires nothing when the launch rejects', async () => {
    const onLaunched = vi.fn()
    const tree = await open(() => Promise.reject(new Error('refused')), onLaunched)
    await launch(tree)
    expect(onLaunched).not.toHaveBeenCalled()
    expect(calls).toEqual([])
  })
})
