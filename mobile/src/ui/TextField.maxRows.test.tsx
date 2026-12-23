// `maxRows` (spec 2026-12-22 "Phone"): the field wraps and grows to that many rows, then scrolls;
// without it the field is one line, as before.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TextField, type TextFieldProps } from './TextField'
import { size, space, type } from './tokens'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const font = vi.hoisted(() => ({ scale: 1 }))
vi.mock('react-native', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useWindowDimensions: () => ({ width: 800, height: 1280, scale: 1, fontScale: font.scale })
}))

beforeEach(() => {
  font.scale = 1
})

function render(props: Partial<TextFieldProps> = {}): ReactTestRenderer {
  let tree: ReactTestRenderer | undefined
  act(() => {
    tree = create(<TextField label="Message" value="" onChangeText={() => undefined} {...props} />)
  })
  return tree as ReactTestRenderer
}

const nodes = (tree: ReactTestRenderer, name: string) =>
  tree.root.findAll((n) => String(n.type) === name)

/** The hidden one-line text that the platform lays out: what a row of this font really takes. */
function layLine(tree: ReactTestRenderer, height: number): void {
  const probe = nodes(tree, 'Text').find((n) => n.props.onLayout !== undefined)
  act(() =>
    (probe?.props.onLayout as (e: unknown) => void)({ nativeEvent: { layout: { height } } })
  )
}

function field(tree: ReactTestRenderer) {
  const node = nodes(tree, 'TextInput')[0]
  return { props: node?.props ?? {}, style: node?.props.style as Record<string, number> }
}

/** Padding and border above and below the rows. */
const FRAME = 2 * space.lg + 2 * size.hairline

describe('TextField maxRows', () => {
  it('without it the field is one line, and nothing is measured', () => {
    const tree = render()
    const { props, style } = field(tree)
    expect(props.multiline).toBeUndefined()
    expect(style.maxHeight).toBeUndefined()
    expect(nodes(tree, 'Text').filter((n) => n.props.onLayout !== undefined)).toEqual([])
  })

  it('with it the field wraps, the action key types a line break, and the height stops at the rows', () => {
    const tree = render({ maxRows: 4 })
    layLine(tree, type.bodyLarge.lineHeight)
    const { props, style } = field(tree)
    expect(props.multiline).toBe(true)
    expect(props.submitBehavior).toBe('newline')
    expect(props.onSubmitEditing).toBeUndefined()
    expect(style.maxHeight).toBe(4 * type.bodyLarge.lineHeight + FRAME)
    expect(style.minHeight).toBe(size.field)
  })

  it('at 200 % font the rows are as high as the platform lays them, not scaled by hand', () => {
    font.scale = 2
    const tree = render({ maxRows: 4 })
    layLine(tree, 40)
    expect(field(tree).style.maxHeight).toBe(4 * 40 + FRAME)
  })

  it.each([
    { what: 'a lower cap wins over the rows', cap: 100, want: 100 },
    { what: 'a cap under one row still shows one row', cap: 30, want: 40 + FRAME }
  ])('$what', ({ cap, want }) => {
    const tree = render({ maxRows: 4, maxHeight: cap })
    layLine(tree, 40)
    expect(field(tree).style.maxHeight).toBe(want)
  })

  it('the measured text is not read by TalkBack', () => {
    const tree = render({ maxRows: 4 })
    const hidden = nodes(tree, 'View').filter(
      (n) => n.props.importantForAccessibility === 'no-hide-descendants'
    )
    expect(hidden).toHaveLength(1)
  })

  it.each([
    { line: type.bodyLarge.lineHeight, want: type.bodyLarge.lineHeight + FRAME },
    { line: 12, want: size.field }
  ])('reports the height of a one-row field for a $line dp line', ({ line, want }) => {
    const onOneRowHeight = vi.fn()
    layLine(render({ maxRows: 4, onOneRowHeight }), line)
    expect(onOneRowHeight).toHaveBeenLastCalledWith(want)
  })
})
