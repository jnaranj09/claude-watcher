// `maxRows` (spec 2026-12-22 "Phone"): the field wraps and grows to that many rows, then scrolls;
// without it the field is one line, as before.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TextField } from './TextField'
import { size, type } from './tokens'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const font = vi.hoisted(() => ({ scale: 1 }))
vi.mock('react-native', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useWindowDimensions: () => ({ width: 800, height: 1280, scale: 1, fontScale: font.scale })
}))

beforeEach(() => {
  font.scale = 1
})

function input(maxRows?: number) {
  let tree: ReactTestRenderer | undefined
  act(() => {
    tree = create(
      <TextField
        label="Message"
        value=""
        onChangeText={() => undefined}
        {...(maxRows === undefined ? {} : { maxRows })}
      />
    )
  })
  const node = (tree as ReactTestRenderer).root.find((n) => String(n.type) === 'TextInput')
  return { props: node.props, style: node.props.style as Record<string, number> }
}

describe('TextField maxRows', () => {
  it('without it the field is one line', () => {
    const { props, style } = input()
    expect(props.multiline).toBeUndefined()
    expect(style.maxHeight).toBeUndefined()
  })

  it('with it the field wraps, the action key types a line break, and the height stops at the rows', () => {
    const { props, style } = input(4)
    expect(props.multiline).toBe(true)
    expect(props.submitBehavior).toBe('newline')
    expect(props.onSubmitEditing).toBeUndefined()
    const rows = (style.maxHeight as number) - 2 * (style.paddingVertical as number)
    expect(Math.floor(rows / type.bodyLarge.lineHeight)).toBe(4)
    expect(style.minHeight).toBe(size.field)
  })

  it('at 200 % font the cap grows with the text, so it still holds the rows', () => {
    font.scale = 2
    const { style } = input(4)
    const rows = (style.maxHeight as number) - 2 * (style.paddingVertical as number)
    expect(rows).toBe(4 * 2 * type.bodyLarge.lineHeight)
  })
})
