// TagChip and TagChipRow (F6 spec, Phone): coloured pills, one line, `+N`, decorative in a row.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { TagChip, TagChipRow, tagsA11ySuffix } from './TagChip'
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

const tags = [
  { id: 'a', name: 'alpha', color: 'red' as const },
  { id: 'b', name: 'beta', color: 'blue' as const },
  { id: 'c', name: 'gamma', color: 'green' as const }
]

describe('tagsA11ySuffix', () => {
  it('is empty without tags and lists names in order', () => {
    expect(tagsA11ySuffix([])).toBe('')
    expect(tagsA11ySuffix([{ name: 'a' }, { name: 'b' }])).toBe(', tags: a, b')
  })
})

describe('TagChip', () => {
  it('shows its name and is not pressable when it has no onRemove', async () => {
    const t = await render(<TagChip tag={tags[0]!} />)
    expect(texts(t)).toEqual(['alpha'])
    expect(t.root.findAll((n) => String(n.type) === 'Pressable')).toHaveLength(0)
  })

  it('removable: a 48 dp row named Remove the <name> tag filter that calls onRemove', async () => {
    const onRemove = vi.fn()
    const t = await render(<TagChip tag={tags[0]!} onRemove={onRemove} />)
    const p = t.root.find((n) => String(n.type) === 'Pressable')
    expect(p.props.accessibilityLabel).toBe('Remove the alpha tag filter')
    expect(p.props.accessibilityRole).toBe('button')
    await act(async () => p.props.onPress())
    expect(onRemove).toHaveBeenCalledTimes(1)
    expect(texts(t)).toEqual(['alpha', '×'])
  })

  it('removeLabel overrides the TalkBack name', async () => {
    const t = await render(<TagChip tag={tags[0]!} onRemove={() => {}} removeLabel="Drop it" />)
    expect(t.root.find((n) => String(n.type) === 'Pressable').props.accessibilityLabel).toBe(
      'Drop it'
    )
  })
})

describe('TagChipRow', () => {
  it('is decorative for TalkBack and draws every tag when nothing was measured', async () => {
    const t = await render(<TagChipRow tags={tags} />)
    const root = byId(t, 'tag-chip-row')
    expect(root.props.importantForAccessibility).toBe('no-hide-descendants')
    expect(texts(t)).toEqual(['alpha', 'beta', 'gamma'])
  })

  it('keeps one line: chips that do not fit become +N', async () => {
    const t = await render(<TagChipRow tags={tags} />)
    const root = byId(t, 'tag-chip-row')
    await act(async () => root.props.onLayout({ nativeEvent: { layout: { width: 200 } } }))
    for (const [i, w] of [100, 100, 100].entries()) {
      const chip = byId(t, `tag-chip-slot-${i}`)
      await act(async () => chip.props.onLayout({ nativeEvent: { layout: { width: w } } }))
    }
    const shown = texts(t)
    expect(shown).toContain('alpha')
    expect(shown).not.toContain('gamma')
    expect(shown.at(-1)).toMatch(/^\+\d+$/)
    expect(Object.assign({}, ...[root.props.style].flat()).flexWrap).not.toBe('wrap')
  })
})
