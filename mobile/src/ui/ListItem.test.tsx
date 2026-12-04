// An action row's icon is a tinted 24 dp image TalkBack skips (the title names the row); `danger`
// (Delete) draws the icon and the title in `error`. A row with no icon draws no image.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it } from 'vitest'
import { ListItem } from './ListItem'
import { darkColors, size } from './tokens'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const ICON = 1

async function render(element: React.JSX.Element): Promise<ReactTestRenderer> {
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(element)
  })
  return tree as ReactTestRenderer
}

const titleColor = (tree: ReactTestRenderer): unknown => {
  const title = tree.root.findAll(
    (n) => String(n.type) === 'Text' && [n.props.children].flat().join('') === 'Delete'
  )[0]
  if (title === undefined) throw new Error('no title')
  return [title.props.style].flat(Infinity).find((s) => s?.color !== undefined)?.color
}

describe('ListItem icon', () => {
  it('draws the icon as a hidden, tinted 24 dp image; the title stays the name', async () => {
    const tree = await render(<ListItem title="Rename" icon={ICON} onPress={() => undefined} />)
    const image = tree.root.findByType('Image' as never)
    expect(image.props.source).toBe(ICON)
    expect(image.props.accessible).toBe(false)
    expect(image.props.importantForAccessibility).toBe('no')
    expect(image.props.style).toMatchObject({
      width: size.icon,
      height: size.icon,
      tintColor: darkColors.onVar
    })
    const row = tree.root.findAll((n) => String(n.type) === 'Pressable')[0]
    expect(row?.props.accessibilityLabel).toBe('Rename')
  })

  it('danger draws the icon and the title in error', async () => {
    const tree = await render(
      <ListItem title="Delete" icon={ICON} danger onPress={() => undefined} />
    )
    expect(tree.root.findByType('Image' as never).props.style).toMatchObject({
      tintColor: darkColors.error
    })
    expect(titleColor(tree)).toBe(darkColors.error)
  })

  it('a row with no icon draws no image', async () => {
    const tree = await render(<ListItem title="~/work/portal" onPress={() => undefined} />)
    expect(tree.root.findAllByType('Image' as never)).toHaveLength(0)
  })
})
