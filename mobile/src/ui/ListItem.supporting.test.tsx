// An empty supporting text draws no second line: a blank line would push the title above the
// row's icon (the launch sheet's Folder row before a folder is picked).
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it } from 'vitest'
import { ListItem } from './ListItem'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const noop = (): void => {}

describe('ListItem supporting', () => {
  it('draws only the title when the supporting text is empty', async () => {
    let tree: ReactTestRenderer | undefined
    await act(async () => {
      tree = create(<ListItem title="Folder" supporting="" onPress={noop} />)
    })
    const lines = (tree as ReactTestRenderer).root.findAll((n) => String(n.type) === 'Text')
    expect(lines.map((n) => [n.props.children].flat().join(''))).toEqual(['Folder'])
  })
})
