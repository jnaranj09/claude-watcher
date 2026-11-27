// The Copy strip copies the selected text, says Copied, then clears the selection; a refused copy
// shows the failure line and keeps the selection.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WORDS } from '../copy'
import { COPIED_MS, CopyStrip } from './CopyStrip'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const setStringAsync = vi.fn<(text: string) => Promise<boolean>>()
vi.mock('expo-clipboard', () => ({ setStringAsync: (t: string) => setStringAsync(t) }))

beforeEach(() => {
  vi.useFakeTimers()
  setStringAsync.mockReset()
})
afterEach(() => {
  vi.useRealTimers()
})

async function render(element: React.JSX.Element): Promise<ReactTestRenderer> {
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(element)
  })
  return tree as ReactTestRenderer
}

async function pressCopy(tree: ReactTestRenderer): Promise<void> {
  const button = tree.root.find(
    (n) => String(n.type) === 'Pressable' && n.props.testID === 'copy-selection'
  )
  await act(async () => {
    ;(button.props.onPress as () => void)()
  })
}

const shows = (tree: ReactTestRenderer, word: string): boolean =>
  tree.root.findAll((n) => String(n.type) === 'Text' && n.props.children === word).length > 0

describe('CopyStrip', () => {
  it('copies the selected text, says Copied, then clears the selection', async () => {
    setStringAsync.mockResolvedValue(true)
    const onDone = vi.fn()
    const tree = await render(<CopyStrip text="git status" onDone={onDone} />)
    await pressCopy(tree)
    expect(setStringAsync).toHaveBeenCalledWith('git status')
    expect(shows(tree, WORDS.copied)).toBe(true)
    expect(onDone).not.toHaveBeenCalled()
    await act(async () => {
      vi.advanceTimersByTime(COPIED_MS)
    })
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('shows the failure line and keeps the selection when the copy is refused', async () => {
    setStringAsync.mockResolvedValue(false)
    const onDone = vi.fn()
    const tree = await render(<CopyStrip text="git status" onDone={onDone} />)
    await pressCopy(tree)
    await act(async () => {
      vi.advanceTimersByTime(COPIED_MS)
    })
    expect(shows(tree, WORDS.actionFailed)).toBe(true)
    expect(onDone).not.toHaveBeenCalled()
  })
})
