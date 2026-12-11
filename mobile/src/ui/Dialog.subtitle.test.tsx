// Dialog additions (F6 spec, Phone): subtitle, dividedActions, onBack, inset.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { reset } from './testing/reanimatedStub'
import { Dialog, type DialogProps } from './Dialog'
import { space } from './tokens'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

afterEach(() => reset())

async function render(p: Partial<DialogProps>): Promise<ReactTestRenderer> {
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(
      <Dialog visible title="Filter" onDismiss={p.onDismiss ?? (() => {})} {...p}>
        {p.children}
      </Dialog>
    )
  })
  return tree as ReactTestRenderer
}
const flat = (n: ReactTestInstance): Record<string, unknown> =>
  Object.assign({}, ...[n.props.style].flat()) as Record<string, unknown>
const modal = (t: ReactTestRenderer): ReactTestInstance =>
  t.root.find((n) => String(n.type) === 'Modal')
const scroll = (t: ReactTestRenderer): ReactTestInstance =>
  t.root.find((n) => String(n.type) === 'ScrollView')

describe('Dialog subtitle', () => {
  it('is a polite live region outside the scroll', async () => {
    const t = await render({ subtitle: '3 shown · 2 hidden' })
    const sub = t.root.find(
      (n) =>
        String(n.type) === 'Text' && [n.props.children].flat().join('') === '3 shown · 2 hidden'
    )
    expect(sub.props.accessibilityLiveRegion).toBe('polite')
    expect(scroll(t).findAll((n) => n === sub)).toHaveLength(0)
  })

  it('draws no subtitle by default', async () => {
    const t = await render({})
    expect(t.root.findAll((n) => n.props.accessibilityLiveRegion === 'polite')).toHaveLength(0)
  })
})

describe('Dialog dividedActions', () => {
  it('draws a 1 dp line above the actions only when asked', async () => {
    const actions = <></>
    const on = await render({ actions, dividedActions: true })
    const off = await render({ actions })
    const line = (t: ReactTestRenderer): ReactTestInstance[] =>
      t.root.findAll((n) => String(n.type) === 'View' && n.props.testID === 'dialog-divider')
    expect(line(on)).toHaveLength(1)
    expect(flat(line(on)[0]!).height).toBe(1)
    expect(line(off)).toHaveLength(0)
  })
})

describe('Dialog onBack', () => {
  it('back calls onBack instead of onDismiss; the scrim still calls onDismiss', async () => {
    const onBack = vi.fn()
    const onDismiss = vi.fn()
    const t = await render({ onBack, onDismiss })
    await act(async () => modal(t).props.onRequestClose())
    expect(onBack).toHaveBeenCalledTimes(1)
    expect(onDismiss).not.toHaveBeenCalled()
    const scrim = t.root.find((n) => String(n.type) === 'Pressable' && n.props.accessible === false)
    await act(async () => scrim.props.onPress())
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })

  it('back calls onDismiss when there is no onBack', async () => {
    const onDismiss = vi.fn()
    const t = await render({ onDismiss })
    await act(async () => modal(t).props.onRequestClose())
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })
})

describe('Dialog inset', () => {
  it('tight pads the body sides by space.md; default keeps the old 2 dp clip inset', async () => {
    const tight = await render({ inset: 'tight' })
    expect(
      flat({ props: { style: scroll(tight).props.contentContainerStyle } } as never)
        .paddingHorizontal
    ).toBe(space.md)
    const dflt = await render({})
    expect(
      flat({ props: { style: scroll(dflt).props.contentContainerStyle } } as never)
        .paddingHorizontal
    ).not.toBe(space.md)
  })
})
