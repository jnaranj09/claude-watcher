// The Needs you card: a 2 dp gold border and no fill (phone-motion D11); only the pressed layer fills.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it } from 'vitest'
import { NeedsCard } from './NeedsCard'
import { pressIn } from './testing/reactNativeStub'
import { darkColors, size } from './tokens'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function mount(): ReactTestRenderer {
  let tree: ReactTestRenderer | undefined
  act(() => {
    tree = create(
      <NeedsCard
        status="Needs you"
        name="a"
        command="Bash: npm test"
        age="1m"
        accessibilityLabel="a"
        onPress={() => undefined}
      />
    )
  })
  return tree as ReactTestRenderer
}

const styleOf = (pressed: boolean): Record<string, unknown> => {
  const tree = mount()
  const pressable = tree.root.findAll((n) => String(n.type) === 'Pressable')[0]
  if (pressable === undefined) throw new Error('no Pressable')
  if (pressed) pressIn(pressable)
  const now = tree.root.findAll((n) => String(n.type) === 'Pressable')[0]
  return Object.assign({}, ...[now?.props.style].flat(2).filter(Boolean))
}

describe('NeedsCard', () => {
  it('has a 2 dp needsInk border on every side and no fill at rest', () => {
    const style = styleOf(false)
    expect(style.borderWidth).toBe(size.outlineFocus)
    expect(size.outlineFocus).toBe(2)
    expect(style.borderColor).toBe(darkColors.needsInk)
    expect(style.borderLeftWidth).toBeUndefined()
    expect(style.backgroundColor).toBeUndefined()
  })

  it('fills only with the pressed state layer', () => {
    expect(styleOf(true).backgroundColor).toEqual(expect.stringContaining('rgba('))
  })

  it('draws the command line in onVar', () => {
    const texts = mount().root.findAll((n) => String(n.type) === 'Text')
    const command = texts.find((t) => t.props.children === 'Bash: npm test')
    const style = [command?.props.style].flat(2).filter(Boolean)
    expect(Object.assign({}, ...style).color).toBe(darkColors.onVar)
  })
})
