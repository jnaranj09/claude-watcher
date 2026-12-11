// `DayCell` (the filter sheet's day grid; spec 2026-12-10 phone tags, "Day mode"). It is not yet in
// `index.ts`, so `touchTarget.test.tsx` and `contrast.test.ts` do not see it: this file runs their
// two checks on it (a pressable of at least 48 dp each way, from its style; the picked cell's
// number on its fill at 4.5:1 in both sets), plus its TalkBack contract.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { StyleSheet } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DayCell, type DayCellProps } from './DayCell'
import { darkColors, lightColors, touch, type ColorRoles } from './tokens'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const BASE: DayCellProps = {
  day: 8,
  label: 'Tuesday, December 8, 2026',
  today: false,
  picked: false,
  disabled: false,
  onPress: () => {}
}

const mounted: ReactTestRenderer[] = []
function cell(props: Partial<DayCellProps> = {}): ReactTestInstance {
  let tree: ReactTestRenderer | undefined
  act(() => {
    tree = create(<DayCell {...BASE} {...props} />)
  })
  mounted.push(tree as ReactTestRenderer)
  return (tree as ReactTestRenderer).root.find((n) => String(n.type) === 'Pressable')
}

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

describe('DayCell', () => {
  afterEach(() => {
    for (const t of mounted.splice(0)) act(() => t.unmount())
  })

  it('is a button named by its full date, showing its day number', () => {
    const c = cell()
    expect(c.props.accessibilityRole).toBe('button')
    expect(c.props.accessibilityLabel).toBe('Tuesday, December 8, 2026')
    expect(c.findByType('Text' as never).props.children).toBe(8)
  })

  it('is at least 48 dp each way (touchTarget.test.tsx rule, from its style)', () => {
    const style = StyleSheet.flatten(cell().props.style)
    expect(style.minWidth).toBeGreaterThanOrEqual(touch.min)
    expect(style.minHeight).toBeGreaterThanOrEqual(touch.min)
  })

  it('a picked day is selected and filled; its number takes bg', () => {
    const c = cell({ picked: true })
    expect(c.props.accessibilityState).toEqual({ disabled: false, selected: true })
    expect(c.props.style.backgroundColor).toBe(darkColors.on)
    expect(StyleSheet.flatten(c.findByType('Text' as never).props.style).color).toBe(darkColors.bg)
  })

  it('a future day is disabled, faint and takes no press', () => {
    const onPress = vi.fn()
    const c = cell({ disabled: true, onPress })
    expect(c.props.accessibilityState).toEqual({ disabled: true, selected: false })
    expect(c.props.disabled).toBe(true)
    expect(c.props.style.opacity).toBeLessThan(1)
  })

  it('today is outlined, another day is not', () => {
    expect(cell({ today: true }).props.style.borderWidth).toBeGreaterThan(0)
    expect(cell().props.style.borderWidth).toBe(0)
  })

  it.each([
    ['dark', darkColors],
    ['light', lightColors]
  ] as [string, ColorRoles][])(
    'the picked number (bg on on) and an unpicked one (on on surfLo) reach 4.5:1 in %s',
    (_name, colors) => {
      expect(ratio(colors.bg, colors.on)).toBeGreaterThanOrEqual(4.5)
      expect(ratio(colors.on, colors.surfLo)).toBeGreaterThanOrEqual(4.5)
    }
  )
})
