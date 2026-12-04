// The banner takes ConnectionCard's look (phone-motion D12): a card with a 40 dp status circle
// and a text action at the right; `inset={false}` drops the outer margins inside a Dialog.
import { StyleSheet } from 'react-native'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it } from 'vitest'
import { Banner, type BannerProps } from './Banner'
import { darkColors, shape, size, space } from './tokens'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

async function render(props: Partial<BannerProps> = {}): Promise<ReactTestRenderer> {
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(<Banner lines={['Went wrong']} testID="b" {...props} />)
  })
  return tree as ReactTestRenderer
}

const flat = (style: unknown): Record<string, unknown> =>
  StyleSheet.flatten(style as never) as Record<string, unknown>

describe('Banner look', () => {
  it('error: an errorCtr card with the card margins and radius, no border', async () => {
    const root = (await render({ tone: 'error' })).root.find(
      (n) => String(n.type) === 'View' && n.props.testID === 'b'
    )
    expect(flat(root.props.style)).toMatchObject({
      backgroundColor: darkColors.errorCtr,
      borderRadius: shape.md,
      marginHorizontal: space.md,
      marginVertical: space.sm,
      borderWidth: 0
    })
  })

  it('info: a surfHi card with a hairline outlineVar border', async () => {
    const root = (await render()).root.find(
      (n) => String(n.type) === 'View' && n.props.testID === 'b'
    )
    expect(flat(root.props.style)).toMatchObject({
      backgroundColor: darkColors.surfHi,
      borderWidth: size.hairline,
      borderColor: darkColors.outlineVar
    })
  })

  it('error: a 40 dp ring with an error "!"', async () => {
    const tree = await render({ tone: 'error' })
    const circle = tree.root.find(
      (n) => n.props.importantForAccessibility === 'no-hide-descendants'
    )
    expect(flat(circle.props.style)).toMatchObject({
      width: 40,
      height: 40,
      borderRadius: shape.full,
      borderWidth: size.outlineFocus,
      borderColor: darkColors.error,
      backgroundColor: 'transparent'
    })
    expect(size.statusIcon).toBe(40)
    const glyph = circle.findAll((n) => String(n.type) === 'Text')[0]
    expect([glyph?.props.children].flat().join('')).toBe('!')
  })

  it('info: a surfHst disk', async () => {
    const circle = (await render()).root.find(
      (n) => n.props.importantForAccessibility === 'no-hide-descendants'
    )
    expect(flat(circle.props.style)).toMatchObject({
      backgroundColor: darkColors.surfHst,
      borderWidth: 0
    })
  })

  it('the action is a 48 dp text action, not a Button, on the same row', async () => {
    let pressed = 0
    const tree = await render({
      tone: 'error',
      actionLabel: 'Try again',
      onAction: () => (pressed += 1)
    })
    const action = tree.root.findByProps({ accessibilityLabel: 'Try again' })
    expect(action.props.accessibilityRole).toBe('button')
    expect(flat(action.props.style({ pressed: false }))).toMatchObject({ minHeight: 48 })
    await act(async () => action.props.onPress())
    expect(pressed).toBe(1)
    const root = tree.root.find((n) => String(n.type) === 'View' && n.props.testID === 'b')
    expect(flat(root.props.style).flexWrap).toBeUndefined()
  })

  it('inset={false}: no margins', async () => {
    const root = (await render({ inset: false })).root.find(
      (n) => String(n.type) === 'View' && n.props.testID === 'b'
    )
    const style = flat(root.props.style)
    expect(style.marginHorizontal).toBe(0)
    expect(style.marginVertical).toBe(0)
  })
})
