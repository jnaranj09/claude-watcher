// CheckRow `content`: a node drawn in place of the label text; the label stays the TalkBack name.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it } from 'vitest'
import { CheckRow } from './CheckRow'
import { Text } from './Text'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('CheckRow content', () => {
  it('replaces the label text and keeps the label as the TalkBack name', async () => {
    let t: ReactTestRenderer | undefined
    await act(async () => {
      t = create(
        <CheckRow label="api" content={<Text>pill</Text>} checked={false} onPress={() => {}} />
      )
    })
    const texts = (t as ReactTestRenderer).root
      .findAll((n) => String(n.type) === 'Text')
      .map((n) => [n.props.children].flat().join(''))
    expect(texts).toEqual(['pill'])
    expect(
      (t as ReactTestRenderer).root.find((n) => String(n.type) === 'Pressable').props
        .accessibilityLabel
    ).toBe('api')
  })
})
