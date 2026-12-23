// `hug` keeps a short text whole in a box as wide as the text (Android rounds the width).
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it } from 'vitest'
import { Text } from './Text'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const textIn = (node: ReactTestInstance | string): string =>
  typeof node === 'string' ? node : node.children.map(textIn).join('')

function shown(element: React.JSX.Element): string {
  let tree: ReactTestRenderer | undefined
  act(() => {
    tree = create(element)
  })
  return textIn((tree as ReactTestRenderer).root)
}

it('ends in a space, and in nothing without it', () => {
  expect(shown(<Text hug>taken back</Text>)).toBe('taken back ')
  expect(shown(<Text>taken back</Text>)).toBe('taken back')
})
