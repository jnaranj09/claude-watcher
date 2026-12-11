// CheckRow (F6 spec, Phone): a 48 dp checkbox row. Filled box when checked, no check glyph.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { CheckRow } from './CheckRow'
import { size } from './tokens'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

async function render(el: React.JSX.Element): Promise<ReactTestRenderer> {
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(el)
  })
  return tree as ReactTestRenderer
}
const row = (t: ReactTestRenderer): ReactTestInstance =>
  t.root.find((n) => String(n.type) === 'Pressable')
const texts = (t: ReactTestRenderer): string[] =>
  t.root.findAll((n) => String(n.type) === 'Text').map((n) => [n.props.children].flat().join(''))

describe('CheckRow', () => {
  it('is a checkbox with checked and busy state and its label as the TalkBack name', async () => {
    const t = await render(<CheckRow label="api" checked onPress={() => {}} />)
    expect(row(t).props.accessibilityRole).toBe('checkbox')
    expect(row(t).props.accessibilityLabel).toBe('api')
    expect(row(t).props.accessibilityState).toEqual({ checked: true, busy: false })
  })

  it('takes an explicit accessibilityLabel and draws end text and supporting text', async () => {
    const t = await render(
      <CheckRow
        label="api"
        endText="Global"
        supporting="/home/u"
        accessibilityLabel="api, Global"
        checked={false}
        onPress={() => {}}
      />
    )
    expect(row(t).props.accessibilityLabel).toBe('api, Global')
    expect(texts(t)).toEqual(['api', '/home/u', 'Global'])
  })

  it('draws no check glyph and fills the box only when checked', async () => {
    const on = await render(<CheckRow label="a" checked onPress={() => {}} />)
    const off = await render(<CheckRow label="a" checked={false} onPress={() => {}} />)
    expect(texts(on)).toEqual(['a'])
    const box = (t: ReactTestRenderer): Record<string, unknown> =>
      Object.assign(
        {},
        ...[
          t.root.find((n) => String(n.type) === 'View' && n.props.testID === 'checkrow-box').props
            .style
        ].flat()
      ) as Record<string, unknown>
    expect(box(on).width).toBe(size.checkbox)
    expect(box(on).backgroundColor).not.toBe('transparent')
    expect(box(off).backgroundColor).toBe('transparent')
  })

  it('busy shows a spinner in the box place, says busy and ignores presses', async () => {
    const onPress = vi.fn()
    const t = await render(<CheckRow label="a" checked={false} busy onPress={onPress} />)
    expect(t.root.findAll((n) => String(n.type) === 'ActivityIndicator')).toHaveLength(1)
    expect(row(t).props.accessibilityState).toEqual({ checked: false, busy: true })
    expect(row(t).props.disabled).toBe(true)
    await act(async () => row(t).props.onPress?.())
    expect(onPress).not.toHaveBeenCalled()
  })

  it('a press calls onPress', async () => {
    const onPress = vi.fn()
    const t = await render(<CheckRow label="a" checked={false} onPress={onPress} />)
    await act(async () => row(t).props.onPress())
    expect(onPress).toHaveBeenCalledTimes(1)
  })
})
