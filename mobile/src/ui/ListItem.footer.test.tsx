// Footer slot and tags suffix on ListItem and NeedsCard (F6 spec, Phone).
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { Text } from 'react-native'
import { describe, expect, it } from 'vitest'
import { ListItem } from './ListItem'
import { NeedsCard } from './NeedsCard'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

async function render(el: React.JSX.Element): Promise<ReactTestRenderer> {
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(el)
  })
  return tree as ReactTestRenderer
}
const label = (t: ReactTestRenderer): unknown =>
  t.root.find((n) => String(n.type) === 'Pressable').props.accessibilityLabel
const hasFooter = (t: ReactTestRenderer): boolean =>
  t.root.findAll((n) => n.props.testID === 'the-footer').length > 0

describe('ListItem footer', () => {
  it('draws the footer and appends the tags suffix to the default label', async () => {
    const t = await render(
      <ListItem
        title="api"
        supporting="idle"
        footer={<Text testID="the-footer">x</Text>}
        accessibilityTagsSuffix=", tags: a, b"
        onPress={() => {}}
      />
    )
    expect(hasFooter(t)).toBe(true)
    expect(label(t)).toBe('api, idle, tags: a, b')
  })

  it('appends to an explicit label too, and changes nothing without the props', async () => {
    const t = await render(
      <ListItem
        title="api"
        accessibilityLabel="api row"
        accessibilityTagsSuffix=", tags: a"
        onPress={() => {}}
      />
    )
    expect(label(t)).toBe('api row, tags: a')
    const plain = await render(<ListItem title="api" onPress={() => {}} />)
    expect(label(plain)).toBe('api')
    expect(hasFooter(plain)).toBe(false)
  })
})

describe('NeedsCard footer', () => {
  it('draws the footer and appends the tags suffix', async () => {
    const t = await render(
      <NeedsCard
        status="Needs you"
        name="x"
        age="1 min"
        accessibilityLabel="x needs you"
        footer={<Text testID="the-footer">x</Text>}
        accessibilityTagsSuffix=", tags: a"
        onPress={() => {}}
      />
    )
    expect(hasFooter(t)).toBe(true)
    expect(label(t)).toBe('x needs you, tags: a')
  })
})
