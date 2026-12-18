// The rounded-track switch (owner pick 2026-12-17): a tab with an `icon` draws the icon before its
// word, icons are `onVar` like the app's other icons, no tab draws a check mark, each tab is
// `size.compact` high with `hitSlop` up to the 48 dp touch floor, and the colours it draws pass the
// contrast floors in both sets (text 4.5:1, icon 3:1).
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { StyleSheet } from 'react-native'
import { describe, expect, it, vi } from 'vitest'
import { SegmentedButton } from './SegmentedButton'
import { darkColors, lightColors, size, touch, type ColorRoles } from './tokens'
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

function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16)
  const channel = (v: number): number => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return (
    0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
  )
}
function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

describe('SegmentedButton, rounded track', () => {
  it('a tab with an icon draws the icon, tinted onVar, before its word', () => {
    const radio = radios(mount(true))[1]
    const kinds = radio
      ?.findAll((n) => ['Image', 'Text'].includes(String(n.type)))
      .map((n) => String(n.type))
    expect(kinds?.[0]).toBe('Image')
    const image = radio?.find((n) => String(n.type) === 'Image')
    expect(StyleSheet.flatten(image?.props.style).tintColor).toBe(darkColors.onVar)
    expect(texts(mount(true))).toEqual(['Chat', 'Terminal'])
  })

  it('no tab draws a check mark, selected or not', () => {
    expect(texts(mount(false))).toEqual(['Chat', 'Terminal'])
  })

  it('each tab is compact, and its slop reaches the 48 dp touch floor', () => {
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

  it.each([
    ['dark', darkColors],
    ['light', lightColors]
  ] as [string, ColorRoles][])('its colours pass the contrast floors (%s)', (_, c) => {
    expect(ratio(c.onVar, c.surfLo)).toBeGreaterThanOrEqual(4.5)
    expect(ratio(c.onSecondaryCtr, c.secondaryCtr)).toBeGreaterThanOrEqual(4.5)
    expect(ratio(c.onVar, c.secondaryCtr)).toBeGreaterThanOrEqual(3)
  })
})
