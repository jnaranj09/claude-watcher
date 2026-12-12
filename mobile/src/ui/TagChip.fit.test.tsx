// TagChipRow and TagChip at real widths (device check 2026-12-11, F6): a first pill wider than the
// row is cut with an ellipsis and stays, never a bare `+N`; a pill is as wide as its name, also in a
// stretching column (the Tags sheet's and the Filter sheet's check rows).
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it } from 'vitest'
import { TagChip, TagChipRow } from './TagChip'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

async function render(el: React.JSX.Element): Promise<ReactTestRenderer> {
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(el)
  })
  return tree as ReactTestRenderer
}
const texts = (t: ReactTestRenderer): string[] =>
  t.root.findAll((n) => String(n.type) === 'Text').map((n) => [n.props.children].flat().join(''))
const byId = (t: ReactTestRenderer, id: string): ReactTestInstance =>
  t.root.find((n) => String(n.type) === 'View' && n.props.testID === id)
const style = (n: ReactTestInstance): Record<string, unknown> =>
  Object.assign({}, ...[n.props.style].flat())

const long = {
  id: 'l',
  name: 'a very long tag name to test wrapping on phones',
  color: 'violet' as const
}
const short = [
  { id: 'b', name: 'beta', color: 'blue' as const },
  { id: 'c', name: 'gamma', color: 'green' as const }
]

async function measure(t: ReactTestRenderer, row: number, slots: number[]): Promise<void> {
  await act(async () =>
    byId(t, 'tag-chip-row').props.onLayout({ nativeEvent: { layout: { width: row } } })
  )
  for (const [i, w] of slots.entries()) {
    await act(async () =>
      byId(t, `tag-chip-slot-${i}`).props.onLayout({ nativeEvent: { layout: { width: w } } })
    )
  }
}

describe('TagChipRow with a first pill wider than the row', () => {
  it('keeps that pill, cut to fit, then +N for the rest', async () => {
    const t = await render(<TagChipRow tags={[long, ...short]} />)
    await measure(t, 300, [400, 60, 60])
    expect(texts(t)).toEqual([long.name, '+2'])
    const slot = style(byId(t, 'tag-chip-slot-0'))
    expect(slot.flexShrink).toBe(1)
    expect(slot.minWidth).toBe(0)
  })

  it('a single pill wider than the row stays, with no +N', async () => {
    const t = await render(<TagChipRow tags={[long]} />)
    await measure(t, 300, [400])
    expect(texts(t)).toEqual([long.name])
  })

  it('the cut pill reporting its clamped width does not bring the hidden pills back', async () => {
    const t = await render(<TagChipRow tags={[long, ...short]} />)
    await measure(t, 300, [400, 60, 60])
    await act(async () =>
      byId(t, 'tag-chip-slot-0').props.onLayout({ nativeEvent: { layout: { width: 120 } } })
    )
    expect(texts(t)).toEqual([long.name, '+2'])
  })

  it('pills that fit keep their natural width', async () => {
    const t = await render(<TagChipRow tags={short} />)
    await measure(t, 300, [60, 60])
    expect(texts(t)).toEqual(['beta', 'gamma'])
    expect(style(byId(t, 'tag-chip-slot-0')).flexShrink).toBe(0)
  })
})

describe('TagChip width', () => {
  it('is as wide as its name in a stretching column (start-aligned, not stretched)', async () => {
    const t = await render(<TagChip tag={short[0]!} />)
    const pill = t.root.findAll((n) => String(n.type) === 'View')[0]!
    expect(style(pill).alignSelf).toBe('flex-start')
  })
})
