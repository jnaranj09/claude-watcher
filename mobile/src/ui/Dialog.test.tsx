// Dialog motion (phone-motion D5, D9, I4): one row of the spec's Dialog table per test. The
// reanimated stub records each animation; `finishAnimations()` ends them (finished = true).
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Text } from 'react-native'
import {
  animationCalls,
  finishAnimations,
  reset,
  setNativeStyles,
  setReducedMotion
} from './testing/reanimatedStub'
import { Dialog, type DialogProps } from './Dialog'
import { motion } from './tokens'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Props = Partial<DialogProps>

function element(p: Props): React.JSX.Element {
  return (
    <Dialog
      visible={p.visible ?? true}
      title={p.title ?? 'Rename'}
      onDismiss={p.onDismiss ?? (() => undefined)}
      variant={p.variant ?? 'dialog'}
      actions={p.actions}
    >
      {p.children}
    </Dialog>
  )
}

async function render(p: Props): Promise<ReactTestRenderer> {
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(element(p))
  })
  return tree as ReactTestRenderer
}

async function update(tree: ReactTestRenderer, p: Props): Promise<void> {
  await act(async () => tree.update(element(p)))
}

async function finish(): Promise<void> {
  await act(async () => finishAnimations())
}

const modal = (tree: ReactTestRenderer): ReactTestInstance[] =>
  tree.root.findAll((n) => String(n.type) === 'Modal')

const panel = (tree: ReactTestRenderer): ReactTestInstance =>
  tree.root.find(
    (n) => String(n.type) === 'Animated.View' && n.props.accessibilityLabel !== undefined
  )

const scrim = (tree: ReactTestRenderer): ReactTestInstance =>
  tree.root.find((n) => String(n.type) === 'Pressable' && n.props.accessible === false)

/** The scrim's fading host: the Animated.View that holds the scrim Pressable. */
const scrimLayer = (tree: ReactTestRenderer): ReactTestInstance => {
  let n: ReactTestInstance | null = scrim(tree).parent
  while (n !== null && String(n.type) !== 'Animated.View') n = n.parent
  if (n === null) throw new Error('no scrim layer')
  return n
}

const style = (tree: ReactTestRenderer): Record<string, unknown> =>
  Object.assign({}, ...[panel(tree).props.style].flat()) as Record<string, unknown>

const texts = (tree: ReactTestRenderer): string[] =>
  tree.root.findAll((n) => String(n.type) === 'Text').map((n) => [n.props.children].flat().join(''))

const calls = (fn: string): { args: unknown[] }[] => animationCalls.filter((c) => c.fn === fn)

afterEach(() => reset())

describe('Dialog motion', () => {
  it('Hidden + visible true → Entering: mounts the Modal with no system animation', async () => {
    const tree = await render({ visible: true })
    expect(modal(tree)).toHaveLength(1)
    expect(modal(tree)[0]?.props.animationType).toBe('none')
    expect(modal(tree)[0]?.props.transparent).toBe(true)
    expect(modal(tree)[0]?.props.statusBarTranslucent).toBe(true)
    expect(modal(tree)[0]?.props.navigationBarTranslucent).toBe(true)
    expect(panel(tree).props.accessibilityLabel).toBe('Rename')
    expect(panel(tree).props.pointerEvents).toBe('auto')
    expect(panel(tree).props.accessibilityViewIsModal).toBe(true)
    expect(panel(tree).props.importantForAccessibility).toBe('auto')
  })

  it('Hidden + visible false stays Hidden: nothing is mounted and nothing animates', async () => {
    const tree = await render({ visible: false })
    expect(modal(tree)).toHaveLength(0)
    expect(animationCalls).toHaveLength(0)
  })

  it('a dialog enters by scaling 0.92 → 1 and fading in with motion.spring', async () => {
    const tree = await render({ visible: true, variant: 'dialog' })
    const springs = calls('withSpring')
    expect(springs.map((c) => c.args[0])).toEqual([1, 1])
    for (const c of springs) expect(c.args[1]).toBe(motion.spring)
    // the scrim fades in over motion.exit's duration
    expect(calls('withTiming')).toHaveLength(1)
    expect(calls('withTiming')[0]?.args[0]).toBe(1)
    expect(calls('withTiming')[0]?.args[1]).toMatchObject({ duration: motion.exit })
    expect(scrimLayer(tree)).toBeDefined()
  })

  it('a dialog starts entering from scale 0.92 and opacity 0', async () => {
    // The enter starts in an effect after the first paint, and nothing re-renders until it ends,
    // so the tree still holds the first paint's style.
    const first = style(await render({ visible: true }))
    expect(first.opacity).toBe(0)
    expect(first.transform).toEqual([{ scale: 0.92 }])
  })

  it('a sheet enters by sliding up from below the screen with motion.springSettle', async () => {
    const first = style(await render({ visible: true, variant: 'sheet' }))
    const [{ translateY }] = first.transform as [{ translateY: number }]
    expect(translateY).toBeGreaterThan(0)
    const springs = calls('withSpring')
    expect(springs).toHaveLength(1)
    expect(springs[0]?.args[0]).toBe(0)
    expect(springs[0]?.args[1]).toBe(motion.springSettle)
  })

  it('Entering + enter done → Shown: nothing more animates, still mounted and touchable', async () => {
    const tree = await render({ visible: true })
    const before = animationCalls.length
    await finish()
    expect(animationCalls).toHaveLength(before)
    expect(modal(tree)).toHaveLength(1)
    expect(panel(tree).props.pointerEvents).toBe('auto')
  })

  it('Entering, Shown + new props while visible: shows the new payload', async () => {
    const tree = await render({ visible: true, title: 'One' })
    await update(tree, { visible: true, title: 'Two', children: <Text>body</Text> })
    expect(texts(tree)).toEqual(['Two', 'body'])
    await finish()
    await update(tree, { visible: true, title: 'Three' })
    expect(texts(tree)).toEqual(['Three'])
  })

  it.each(['dialog', 'sheet'] as const)(
    'Shown + visible false → Leaving (%s): still mounted, takes no touches, exits over motion.exit',
    async (variant) => {
      const tree = await render({ visible: true, variant })
      await finish()
      animationCalls.length = 0
      await update(tree, { visible: false, variant })
      expect(modal(tree)).toHaveLength(1)
      expect(panel(tree).props.pointerEvents).toBe('none')
      expect(scrimLayer(tree).props.pointerEvents).toBe('none')
      // TalkBack can no longer reach (and double-tap) a leaving action
      expect(panel(tree).props.importantForAccessibility).toBe('no-hide-descendants')
      expect(panel(tree).props.accessibilityViewIsModal).toBe(false)
      const timings = calls('withTiming')
      // dialog: scale to 0.96 and fade out; sheet: slide down; both: scrim fades out
      expect(timings).toHaveLength(variant === 'dialog' ? 3 : 2)
      for (const t of timings) expect(t.args[1]).toMatchObject({ duration: motion.exit })
      if (variant === 'dialog') expect(timings.map((t) => t.args[0])).toContain(0.96)
      expect(calls('withSpring')).toHaveLength(0)
    }
  )

  it('Entering + visible false → Leaving', async () => {
    const tree = await render({ visible: true })
    await update(tree, { visible: false })
    expect(modal(tree)).toHaveLength(1)
    expect(panel(tree).props.pointerEvents).toBe('none')
  })

  it('Leaving keeps the last payload when the caller empties its props', async () => {
    const tree = await render({
      visible: true,
      title: 'Session',
      variant: 'sheet',
      children: <Text>Archive</Text>,
      actions: <Text>Close</Text>
    })
    await finish()
    // SessionActions renders `<Dialog visible={false} title="" />` once its session is null.
    await update(tree, { visible: false, title: '', variant: 'dialog' })
    expect(texts(tree)).toEqual(['Session', 'Archive', 'Close'])
    expect(panel(tree).props.accessibilityLabel).toBe('Session')
    // still the sheet: the handle is there and the panel slid down, not scaled
    expect(calls('withTiming').map((t) => t.args[0])).not.toContain(0.96)
  })

  it('Leaving + exit done → Hidden: unmounts the Modal', async () => {
    const tree = await render({ visible: true })
    await finish()
    await update(tree, { visible: false, title: '' })
    await finish()
    expect(modal(tree)).toHaveLength(0)
  })

  it('Leaving + back or scrim → Leaving: onDismiss is not called again', async () => {
    const onDismiss = vi.fn()
    const tree = await render({ visible: true, onDismiss })
    await finish()
    await update(tree, { visible: false, onDismiss })
    await act(async () => {
      modal(tree)[0]?.props.onRequestClose()
      scrim(tree).props.onPress()
    })
    expect(onDismiss).not.toHaveBeenCalled()
    expect(modal(tree)).toHaveLength(1)
  })

  it('back and the scrim close it while shown', async () => {
    const onDismiss = vi.fn()
    const tree = await render({ visible: true, onDismiss })
    await act(async () => {
      modal(tree)[0]?.props.onRequestClose()
      scrim(tree).props.onPress()
    })
    expect(onDismiss).toHaveBeenCalledTimes(2)
  })

  it('Leaving + visible true → Entering: the new payload, touchable, enters from where it is', async () => {
    const tree = await render({ visible: true, title: 'Old' })
    await finish()
    await update(tree, { visible: false, title: '' })
    animationCalls.length = 0
    await update(tree, { visible: true, title: 'New' })
    expect(texts(tree)).toEqual(['New'])
    expect(panel(tree).props.pointerEvents).toBe('auto')
    expect(panel(tree).props.importantForAccessibility).toBe('auto')
    expect(panel(tree).props.accessibilityViewIsModal).toBe(true)
    // from where the exit left it (scale 0.96, clear), not reset to the enter's 0.92 start
    expect(style(tree).transform).toEqual([{ scale: 0.96 }])
    expect(style(tree).opacity).toBe(0)
    expect(calls('withSpring').map((c) => c.args[0])).toEqual([1, 1])
  })

  it('closed and reopened during its exit: the old exit ending does not unmount the new one', async () => {
    const tree = await render({ visible: true, title: 'Old' })
    await finish()
    await update(tree, { visible: false, title: '' })
    await update(tree, { visible: true, title: 'New' })
    // ends the old exit and the new enter, in that order
    await finish()
    expect(modal(tree)).toHaveLength(1)
    expect(texts(tree)).toEqual(['New'])
    expect(panel(tree).props.pointerEvents).toBe('auto')
    // and it still closes normally afterwards
    await update(tree, { visible: false })
    await finish()
    expect(modal(tree)).toHaveLength(0)
  })

  it('closed, reopened and closed again: a late end of the first exit does not cut the second', async () => {
    const tree = await render({ visible: true })
    await finish()
    await update(tree, { visible: false })
    const firstExit = animationCalls.filter((c) => typeof c.callback === 'function').at(-1)
    await update(tree, { visible: true })
    await update(tree, { visible: false })
    await act(async () => (firstExit?.callback as (finished: boolean) => void)(true))
    expect(modal(tree)).toHaveLength(1)
    await finish()
    expect(modal(tree)).toHaveLength(0)
  })

  it('under reduced motion, visible false unmounts at once (no leaving phase)', async () => {
    setReducedMotion(true)
    const tree = await render({ visible: true })
    await finish()
    await update(tree, { visible: false })
    expect(modal(tree)).toHaveLength(0)
  })

  it('under reduced motion, visible false while entering unmounts at once', async () => {
    setReducedMotion(true)
    const tree = await render({ visible: true })
    await update(tree, { visible: false })
    expect(modal(tree)).toHaveLength(0)
  })
})

// The device pass's More actions bug: `SessionActions` renders `<Dialog visible={false} />` (the
// default `dialog` variant) until a session is picked, then a `variant="sheet"` Dialog in the same
// place. On a device the panel's first frame takes the animated style the hook was FIRST given
// (the dialog's: opacity 0, from the Hidden reset), and the sheet's style never writes `opacity`,
// so the panel stayed clear: only the scrim showed. `setNativeStyles` applies styles that way.
describe('Dialog variant chosen after the first render (native style application)', () => {
  it('first rendered hidden as a dialog, opened as a sheet: the panel is not left clear', async () => {
    setNativeStyles(true)
    const tree = await render({ visible: false, variant: 'dialog', title: '' })
    await update(tree, { visible: true, variant: 'sheet', title: 'cw-1' })
    expect(style(tree).opacity ?? 1).toBe(1)
    await finish()
    expect(style(tree).opacity ?? 1).toBe(1)
    expect(style(tree).transform).toEqual([{ translateY: 0 }])
  })

  it('first rendered hidden as a sheet, opened as a dialog: the panel is not left off screen', async () => {
    setNativeStyles(true)
    const tree = await render({ visible: false, variant: 'sheet', title: '' })
    await update(tree, { visible: true, variant: 'dialog', title: 'Rename' })
    await finish()
    expect(style(tree).opacity).toBe(1)
    expect(style(tree).transform).toEqual([{ scale: 1 }])
  })
})
