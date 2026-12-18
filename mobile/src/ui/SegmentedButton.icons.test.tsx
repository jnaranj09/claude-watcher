// The compact icon switch (owner 2026-12-17): a segment with an `icon` draws the icon only (its
// label stays its TalkBack name), no segment draws a check mark, and each segment is `size.compact`
// high with `hitSlop` up to the 48 dp touch floor.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { StyleSheet } from 'react-native'
import { describe, expect, it, vi } from 'vitest'
import { SegmentedButton } from './SegmentedButton'
import { size, touch } from './tokens'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const ICON = { uri: 'icon.png' }

function mount(withIcons: boolean): ReactTestRenderer {
  const options = [
    { value: 'chat', label: 'Chat', ...(withIcons ? { icon: ICON } : {}) },
    { value: 'terminal', label: 'Terminal', ...(withIcons ? { icon: ICON } : {}) }
  ]
  let tree: ReactTestRenderer | undefined
  act(() => {
    tree = create(<SegmentedButton options={options} value="chat" onChange={vi.fn()} />)
  })
  return tree as ReactTestRenderer
}
const texts = (tree: ReactTestRenderer): string[] =>
  tree.root
    .findAll((n) => String(n.type) === 'Text')
    .flatMap((n) => n.children.filter((c): c is string => typeof c === 'string'))
const radios = (tree: ReactTestRenderer) =>
  tree.root.findAll((n) => String(n.type) === 'Pressable' && n.props.accessibilityRole === 'radio')

describe('SegmentedButton, compact with icons', () => {
  it('an icon segment draws its icon and no text; the label stays its TalkBack name', () => {
    const tree = mount(true)
    expect(tree.root.findAll((n) => String(n.type) === 'Image')).toHaveLength(2)
    expect(texts(tree)).toEqual([])
    expect(radios(tree).map((r) => r.props.accessibilityLabel)).toEqual(['Chat', 'Terminal'])
  })

  it('no segment draws a check mark, selected or not', () => {
    expect(texts(mount(false))).toEqual(['Chat', 'Terminal'])
  })

  it('each segment is compact, and its slop reaches the 48 dp touch floor', () => {
    for (const radio of radios(mount(true))) {
      const raw = radio.props.style as object | ((s: { pressed: boolean }) => object)
      const style = StyleSheet.flatten(
        typeof raw === 'function' ? raw({ pressed: false }) : raw
      ) as { height: number }
      const slop = radio.props.hitSlop as { top: number; bottom: number }
      expect(style.height).toBe(size.compact)
      expect(style.height + slop.top + slop.bottom).toBe(touch.min)
    }
  })
})
