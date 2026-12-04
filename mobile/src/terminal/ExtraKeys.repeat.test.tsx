// The extra keys apply a latched Ctrl or Alt themselves, and a held arrow keeps the chunk it
// started with (spec 2026-11-28 phone key repeat): the parent clears the latch after the first
// send, yet every repeat of that hold still carries Ctrl.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ExtraKeys } from './ExtraKeys'
import { NO_MODIFIERS, type Modifiers } from './keys'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const CTRL: Modifiers = { ctrl: true, alt: false }

function setup(mods: Modifiers): {
  tree: ReactTestRenderer
  onSend: ReturnType<typeof vi.fn>
  setMods: (m: Modifiers) => void
} {
  const onSend = vi.fn()
  const element = (m: Modifiers): React.JSX.Element => (
    <ExtraKeys mods={m} onSend={onSend} onToggle={vi.fn()} />
  )
  let tree: ReactTestRenderer | undefined
  act(() => {
    tree = create(element(mods))
  })
  const t = tree as ReactTestRenderer
  return {
    tree: t,
    onSend,
    setMods: (m) => {
      act(() => {
        t.update(element(m))
      })
    }
  }
}

const key = (tree: ReactTestRenderer, name: string): Record<string, unknown> => {
  const node = tree.root.findAll(
    (n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === name
  )[0]
  if (node === undefined) throw new Error(`no key ${name}`)
  return node.props as Record<string, unknown>
}
const call = (
  tree: ReactTestRenderer,
  name: string,
  prop: 'onPressIn' | 'onPressOut' | 'onPress'
): void => {
  act(() => {
    ;(key(tree, name)[prop] as () => void)()
  })
}
const advance = (ms: number): void => {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

describe('ExtraKeys modifiers and repeat', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('Ctrl latched, a tap on ← sends the Ctrl form', () => {
    const { tree, onSend } = setup(CTRL)
    call(tree, 'Arrow left', 'onPressIn')
    call(tree, 'Arrow left', 'onPressOut')
    call(tree, 'Arrow left', 'onPress')
    expect(onSend.mock.calls).toEqual([['\x1b[1;5D']])
  })

  it('Ctrl latched, a held ← repeats the Ctrl form after the parent clears the latch', () => {
    const { tree, onSend, setMods } = setup(CTRL)
    call(tree, 'Arrow left', 'onPressIn')
    advance(400)
    setMods(NO_MODIFIERS)
    advance(80)
    expect(onSend.mock.calls).toEqual([['\x1b[1;5D'], ['\x1b[1;5D']])
  })

  it.each(['Escape', 'Home'])('%s never repeats while held', (name) => {
    const { tree, onSend } = setup(NO_MODIFIERS)
    call(tree, name, 'onPressIn')
    advance(2000)
    expect(onSend).not.toHaveBeenCalled()
  })
})
