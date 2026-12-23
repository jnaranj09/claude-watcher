// The message box's round button: 36 dp drawn inside a 48 dp target.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { StyleSheet } from 'react-native'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import sendPng from '../../assets/icons/send.png'
import { ActionButton, type ActionButtonProps } from './ActionButton'
import { animationCalls, reset } from './testing/reanimatedStub'
import { pressIn, pressOut } from './testing/reactNativeStub'
import { darkColors, motion, size, touch } from './tokens'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

beforeEach(() => reset())

function render(props: Partial<ActionButtonProps> = {}): ReactTestRenderer {
  let tree: ReactTestRenderer | undefined
  act(() => {
    tree = create(<ActionButton icon={sendPng} label="Send" onPress={() => undefined} {...props} />)
  })
  return tree as ReactTestRenderer
}

const host = (tree: ReactTestRenderer, name: string): ReactTestInstance[] =>
  tree.root.findAll((n) => String(n.type) === name)
const pressable = (tree: ReactTestRenderer): ReactTestInstance =>
  host(tree, 'Pressable')[0] as ReactTestInstance
const circle = (tree: ReactTestRenderer) => StyleSheet.flatten(host(tree, 'View')[0]?.props.style)
const tint = (tree: ReactTestRenderer): unknown =>
  StyleSheet.flatten(host(tree, 'Image')[0]?.props.style).tintColor

describe('ActionButton', () => {
  it('is a 48 dp button named by its label, with a 36 dp circle', () => {
    const tree = render()
    const style = StyleSheet.flatten(pressable(tree).props.style)
    expect([style.width, style.height]).toEqual([touch.min, touch.min])
    expect([circle(tree).width, circle(tree).height]).toEqual([size.action, size.action])
    expect(pressable(tree).props.accessibilityLabel).toBe('Send')
  })

  it.each<[string, Partial<ActionButtonProps>, string, string]>([
    ['primary', {}, darkColors.primary, darkColors.onPrimary],
    ['neutral', { tone: 'neutral' }, darkColors.surfHst, darkColors.on],
    ['disabled', { disabled: true }, darkColors.surfHst, darkColors.outline]
  ])('%s has its ground and icon colour, at full opacity', (_name, props, ground, ink) => {
    const tree = render(props)
    expect([circle(tree).backgroundColor, tint(tree)]).toEqual([ground, ink])
    expect(circle(tree).opacity).toBeUndefined()
    expect(StyleSheet.flatten(pressable(tree).props.style).opacity).toBeUndefined()
  })

  it('busy shows a spinner for the icon, is not pressable and says busy', () => {
    const tree = render({ busy: true })
    expect(host(tree, 'ActivityIndicator')).toHaveLength(1)
    expect(host(tree, 'Image')).toHaveLength(0)
    expect(pressable(tree).props.disabled).toBe(true)
    expect(pressable(tree).props.accessibilityState).toEqual({ disabled: true, busy: true })
  })

  it('calls onPress', () => {
    const onPress = vi.fn()
    const tree = render({ onPress })
    act(() => (pressable(tree).props.onPress as () => void)())
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it('scales on press like IconButton and shows a state layer', () => {
    const tree = render()
    pressIn(pressable(tree))
    expect(host(tree, 'View')).toHaveLength(2)
    pressOut(pressable(tree))
    expect(host(tree, 'View')).toHaveLength(1)
    expect(animationCalls.map((c) => [c.fn, ...c.args])).toEqual([
      ['withSpring', motion.pressScale, motion.springSnappy],
      ['withSpring', 1, motion.springSnappy]
    ])
  })
})
