// The message box: the text on top, the actions bottom right, inside one rounded box.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { StyleSheet, View } from 'react-native'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MessageBox, type MessageBoxProps } from './MessageBox'
import { darkColors, shape, size, space, touch, type } from './tokens'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const font = vi.hoisted(() => ({ scale: 1 }))
vi.mock('react-native', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useWindowDimensions: () => ({ width: 800, height: 1280, scale: 1, fontScale: font.scale })
}))

beforeEach(() => {
  font.scale = 1
})

const LINE = type.bodyLarge.lineHeight

function render(props: Partial<MessageBoxProps> = {}): ReactTestRenderer {
  let tree: ReactTestRenderer | undefined
  act(() => {
    tree = create(
      <MessageBox
        label="Message"
        value=""
        onChangeText={() => undefined}
        maxRows={6}
        actions={<View testID="action" />}
        testID="box"
        {...props}
      />
    )
  })
  return tree as ReactTestRenderer
}

const host = (tree: ReactTestRenderer, name: string): ReactTestInstance[] =>
  tree.root.findAll((n) => String(n.type) === name)

function layLine(tree: ReactTestRenderer, height: number): void {
  const probe = host(tree, 'Text').find((n) => n.props.onLayout !== undefined)
  act(() =>
    (probe?.props.onLayout as (e: unknown) => void)({ nativeEvent: { layout: { height } } })
  )
}

const input = (tree: ReactTestRenderer) =>
  StyleSheet.flatten(host(tree, 'TextInput')[0]?.props.style)
/** The height the text itself may take: the input less the padding that makes it a target. */
const textMax = (tree: ReactTestRenderer): number =>
  (input(tree).maxHeight as number) - 2 * (input(tree).paddingVertical as number)

describe('MessageBox', () => {
  it('is one rounded, outlined box on the surface', () => {
    const box = StyleSheet.flatten(
      host(render(), 'View').find((n) => n.props.testID === 'box')?.props.style
    )
    expect(box).toMatchObject({
      borderRadius: shape.xl,
      borderWidth: size.hairline,
      borderColor: darkColors.outlineVar,
      backgroundColor: darkColors.surf,
      paddingTop: space.lg
    })
  })

  it('puts the actions under the text, to the right', () => {
    const tree = render()
    const row = host(tree, 'View').find((n) => n.props.testID === 'box-actions')
    expect(StyleSheet.flatten(row?.props.style)).toMatchObject({
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: space.sm
    })
    expect(row?.props.pointerEvents).toBe('box-none')
    const order = host(tree, 'View')
      .map((n) => n.props.testID)
      .filter((id) => id === 'action')
    expect(order).toEqual(['action'])
    expect(JSON.stringify(tree.toJSON()).indexOf('TextInput')).toBeLessThan(
      JSON.stringify(tree.toJSON()).indexOf('box-actions')
    )
  })

  it('the field has no label row and no frame; the label is its hint and its name', () => {
    const tree = render()
    expect(host(tree, 'TextInput')[0]?.props).toMatchObject({
      placeholder: 'Message',
      accessibilityLabel: 'Message',
      multiline: true
    })
    expect(input(tree).borderWidth).toBeUndefined()
    expect(host(tree, 'Text').filter((n) => n.children.includes('Message'))).toEqual([])
  })

  it.each([1, 2])('at font scale %d one row is a 48 dp target that takes one row of room', (s) => {
    font.scale = s
    const tree = render()
    layLine(tree, s * LINE)
    const style = input(tree)
    const pad = style.paddingVertical as number
    expect(style.minHeight).toBe(Math.max(touch.min, s * LINE))
    expect((style.minHeight as number) - 2 * pad).toBe(s * LINE)
    const margins = host(tree, 'View').map((n) => StyleSheet.flatten(n.props.style)?.marginVertical)
    expect(margins).toContain(-pad)
  })

  it('grows to 6 rows', () => {
    const tree = render()
    layLine(tree, LINE)
    expect(textMax(tree)).toBe(144)
  })

  it.each([
    [90, 90],
    [10, LINE]
  ])('a height cap of %i gives the text %i', (maxTextHeight, want) => {
    const tree = render({ maxTextHeight })
    layLine(tree, LINE)
    expect(textMax(tree)).toBe(want)
  })

  it('with a note there is no field, and the note is in the needs colour', () => {
    const tree = render({ note: { text: 'Answer Claude first.', tone: 'needsInk' } })
    expect(host(tree, 'TextInput')).toEqual([])
    const note = host(tree, 'Text').find((n) => n.children.includes('Answer Claude first.'))
    expect(StyleSheet.flatten(note?.props.style).color).toBe(darkColors.needsInk)
  })
})
