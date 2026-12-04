// Press feedback (phone-motion D6): the four pressable primitives scale to `motion.pressScale` on
// press-in and spring back to 1 on press-out, and a caller's own press handlers still run.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Button } from './Button'
import { IconButton } from './IconButton'
import { ListItem } from './ListItem'
import { NeedsCard } from './NeedsCard'
import { motion } from './tokens'
import { pressIn, pressOut } from './testing/reactNativeStub'
import { animationCalls, reset } from './testing/reanimatedStub'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

beforeEach(() => reset())

const noop = (): void => undefined
const cases: [string, (p: object) => React.JSX.Element][] = [
  ['Button', (p) => <Button label="Go" onPress={noop} {...p} />],
  ['IconButton', (p) => <IconButton glyph="+" label="Add" onPress={noop} {...p} />],
  ['ListItem', (p) => <ListItem title="Row" onPress={noop} {...p} />],
  [
    'NeedsCard',
    (p) => (
      <NeedsCard
        status="Needs you"
        name="a"
        age="1m"
        accessibilityLabel="a"
        onPress={noop}
        {...p}
      />
    )
  ]
]

describe.each(cases)('%s press feedback', (name, make) => {
  const mount = (props: object): ReactTestRenderer => {
    let tree: ReactTestRenderer | undefined
    act(() => {
      tree = create(make(props))
    })
    return tree as ReactTestRenderer
  }
  const pressable = (tree: ReactTestRenderer): { props: Record<string, unknown> } =>
    tree.root.findAll((n) => String(n.type) === 'Pressable')[0] as never

  it(`${name} springs to pressScale on press-in and back to 1 on press-out`, () => {
    const tree = mount({})
    pressIn(pressable(tree))
    pressOut(pressable(tree))
    expect(animationCalls.map((c) => [c.fn, ...c.args])).toEqual([
      ['withSpring', motion.pressScale, motion.springSnappy],
      ['withSpring', 1, motion.springSnappy]
    ])
  })

  if (name !== 'Button') {
    it(`${name} still calls the caller's onPressIn and onPressOut`, () => {
      const onPressIn = vi.fn()
      const onPressOut = vi.fn()
      const tree = mount({ onPressIn, onPressOut })
      pressIn(pressable(tree))
      pressOut(pressable(tree))
      expect(onPressIn).toHaveBeenCalledTimes(1)
      expect(onPressOut).toHaveBeenCalledTimes(1)
    })
  }
})
