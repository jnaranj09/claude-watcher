// Allow and Deny send claude's own keys as ONE chunk each (spec §9); the extra keys send their
// sequences and Ctrl and Alt latch.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { ALLOW_KEY, DENY_KEY } from '@shared/remote/keys'
import { ApprovalStrip, ExtraKeys } from './ExtraKeys'
import { NO_MODIFIERS } from './keys'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

async function render(element: React.JSX.Element): Promise<ReactTestRenderer> {
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(element)
  })
  return tree as ReactTestRenderer
}

const press = (
  tree: ReactTestRenderer,
  predicate: (props: Record<string, unknown>) => boolean
): void => {
  const node = tree.root.findAll((n) => String(n.type) === 'Pressable' && predicate(n.props))[0]
  if (node === undefined) throw new Error('no such control')
  ;(node.props.onPress as () => void)()
}

describe('ApprovalStrip', () => {
  it('Allow sends 1 and Deny sends Escape, one chunk each', async () => {
    const onSend = vi.fn()
    const tree = await render(<ApprovalStrip onSend={onSend} />)
    press(tree, (p) => p.testID === 'allow')
    press(tree, (p) => p.testID === 'deny')
    expect(onSend.mock.calls).toEqual([['1'], ['\x1b']])
    expect(ALLOW_KEY).toBe('1')
    expect(DENY_KEY).toBe('\x1b')
  })

  it('names what each button sends for TalkBack', async () => {
    const tree = await render(<ApprovalStrip onSend={vi.fn()} />)
    const labels = tree.root
      .findAll((n) => String(n.type) === 'Pressable')
      .map((n) => n.props.accessibilityLabel)
    expect(labels).toEqual(['Deny: send Escape', 'Allow: send 1'])
  })
})

describe('ExtraKeys', () => {
  it('sends each key sequence', async () => {
    const onSend = vi.fn()
    const tree = await render(<ExtraKeys mods={NO_MODIFIERS} onSend={onSend} onToggle={vi.fn()} />)
    for (const name of ['Escape', 'Tab', 'Arrow up', 'Slash'])
      press(tree, (p) => p.accessibilityLabel === name)
    expect(onSend.mock.calls).toEqual([['\x1b'], ['\t'], ['\x1b[A'], ['/']])
  })

  it('Ctrl and Alt toggle instead of sending, and show when latched', async () => {
    const onSend = vi.fn()
    const onToggle = vi.fn()
    const tree = await render(
      <ExtraKeys mods={{ ctrl: true, alt: false }} onSend={onSend} onToggle={onToggle} />
    )
    press(tree, (p) => p.accessibilityLabel === 'Control')
    press(tree, (p) => p.accessibilityLabel === 'Alt')
    expect(onToggle.mock.calls).toEqual([['ctrl'], ['alt']])
    expect(onSend).not.toHaveBeenCalled()
    const control = tree.root.findAll(
      (n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === 'Control'
    )[0]
    expect(control?.props.accessibilityState).toMatchObject({ selected: true })
  })

  it('sends nothing while disabled', async () => {
    const tree = await render(
      <ExtraKeys mods={NO_MODIFIERS} onSend={vi.fn()} onToggle={vi.fn()} disabled />
    )
    const esc = tree.root.findAll(
      (n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === 'Escape'
    )[0]
    expect(esc?.props.disabled).toBe(true)
  })
})
