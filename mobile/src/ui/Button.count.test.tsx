// Button count (F6 spec, Phone): a number badge after the label, TalkBack `Filter, <n> on`.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it } from 'vitest'
import { Button } from './Button'
import { size } from './tokens'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

async function render(count?: number): Promise<ReactTestRenderer> {
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    const extra = count === undefined ? {} : { count }
    tree = create(<Button label="Filter" variant="tonal" {...extra} onPress={() => {}} />)
  })
  return tree as ReactTestRenderer
}
const label = (t: ReactTestRenderer): unknown =>
  t.root.find((n) => String(n.type) === 'Pressable').props.accessibilityLabel
const badge = (t: ReactTestRenderer): ReturnType<ReactTestRenderer['root']['findAll']> =>
  t.root.findAll((n) => String(n.type) === 'View' && n.props.testID === 'button-count')

describe('Button count', () => {
  it('count 2 draws a badge of at least size.badge and says Filter, 2 on', async () => {
    const t = await render(2)
    expect(label(t)).toBe('Filter, 2 on')
    expect(badge(t)).toHaveLength(1)
    const style = Object.assign({}, ...[badge(t)[0]!.props.style].flat()) as Record<string, number>
    expect(style.minWidth).toBe(size.badge)
    expect(style.minHeight).toBe(size.badge)
    const texts = t.root.findAll((n) => String(n.type) === 'Text').map((n) => n.props.children)
    expect(texts).toEqual(['Filter', 2])
  })

  it.each([undefined, 0])('count %s draws no badge and keeps the label as the name', async (n) => {
    const t = await render(n)
    expect(badge(t)).toHaveLength(0)
    expect(label(t)).toBe('Filter')
  })
})
