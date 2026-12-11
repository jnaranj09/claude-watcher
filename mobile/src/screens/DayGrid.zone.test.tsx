// I21, the day grid near midnight in Europe/Berlin (the `zone-berlin` project sets TZ): "today",
// the future days and the month shown are LOCAL calendar days, never the UTC day `now` falls on.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DayGrid } from './DayGrid'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// 00:30 in Berlin is 23:30 UTC the day before.
const DEC_11_0030 = Date.UTC(2026, 11, 10, 23, 30)
const JAN_1_0030 = Date.UTC(2026, 11, 31, 23, 30)

const mounted: ReactTestRenderer[] = []
function render(
  now: number,
  value: string | null = null
): {
  tree: ReactTestRenderer
  onPick: ReturnType<typeof vi.fn>
} {
  const onPick = vi.fn()
  let tree: ReactTestRenderer | undefined
  act(() => {
    tree = create(<DayGrid value={value} now={now} onPick={onPick} />)
  })
  mounted.push(tree as ReactTestRenderer)
  return { tree: tree as ReactTestRenderer, onPick }
}
const cell = (t: ReactTestRenderer, label: string): ReactTestInstance =>
  t.root.find((n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === label)
const texts = (t: ReactTestRenderer): string[] =>
  t.root.findAll((n) => String(n.type) === 'Text').map((n) => [n.props.children].flat().join(''))

describe('DayGrid in Europe/Berlin near midnight', () => {
  afterEach(() => {
    for (const t of mounted.splice(0)) act(() => t.unmount())
  })

  it('runs in Berlin', () => {
    expect(new Date(DEC_11_0030).getDate()).toBe(11)
  })

  it('today is the local day: Dec 11 is pickable and outlined, Dec 12 is in the future', async () => {
    const { tree, onPick } = render(DEC_11_0030)
    const today = cell(tree, 'Friday, December 11, 2026')
    expect(today.props.accessibilityState.disabled).toBe(false)
    expect(today.props.style.borderWidth).toBeGreaterThan(0)
    expect(cell(tree, 'Saturday, December 12, 2026').props.accessibilityState.disabled).toBe(true)
    await act(async () => today.props.onPress())
    expect(onPick).toHaveBeenCalledWith('2026-12-11')
  })

  it('on New Year at 00:30 the grid shows January 2027 and Next is off', () => {
    const { tree } = render(JAN_1_0030)
    expect(texts(tree)).toContain('January 2027')
    expect(cell(tree, 'Next month').props.accessibilityState.disabled).toBe(true)
    expect(cell(tree, 'Friday, January 1, 2027').props.accessibilityState.disabled).toBe(false)
  })

  it('opens on the month of the picked day and fills it', () => {
    const { tree } = render(DEC_11_0030, '2026-11-03')
    expect(texts(tree)).toContain('November 2026')
    expect(cell(tree, 'Tuesday, November 3, 2026').props.accessibilityState.selected).toBe(true)
  })
})
