// A row's running action (Button's pattern): `busy` draws a spinner at the row's end, and a busy or
// disabled row is not pressable and tells TalkBack so. A plain row stays pressable with no spinner.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it } from 'vitest'
import { ListItem } from './ListItem'
import { stateLayer } from './tokens'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

async function render(element: React.JSX.Element): Promise<ReactTestRenderer> {
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(element)
  })
  return tree as ReactTestRenderer
}

const row = (tree: ReactTestRenderer): ReturnType<ReactTestRenderer['root']['find']> =>
  tree.root.find((n) => String(n.type) === 'Pressable')

const spinners = (tree: ReactTestRenderer): number =>
  tree.root.findAll((n) => String(n.type) === 'ActivityIndicator').length

describe('ListItem busy and disabled', () => {
  it('busy draws a spinner, is not pressable and is announced busy', async () => {
    const tree = await render(<ListItem title="alpha" busy onPress={() => undefined} />)
    expect(spinners(tree)).toBe(1)
    expect(row(tree).props.disabled).toBe(true)
    expect(row(tree).props.accessibilityState).toMatchObject({ busy: true, disabled: true })
  })

  it('disabled is not pressable, is announced disabled, is dimmed and has no spinner', async () => {
    const tree = await render(<ListItem title="beta" disabled onPress={() => undefined} />)
    expect(spinners(tree)).toBe(0)
    expect(row(tree).props.disabled).toBe(true)
    expect(row(tree).props.accessibilityState).toMatchObject({ busy: false, disabled: true })
    expect(row(tree).props.style).toMatchObject({ opacity: stateLayer.disabled })
  })

  it('a plain row is pressable, with no spinner', async () => {
    const tree = await render(<ListItem title="gamma" onPress={() => undefined} />)
    expect(spinners(tree)).toBe(0)
    expect(row(tree).props.disabled).toBe(false)
    expect(row(tree).props.accessibilityState).toMatchObject({ busy: false, disabled: false })
    expect(row(tree).props.style).toMatchObject({ opacity: 1 })
  })
})
