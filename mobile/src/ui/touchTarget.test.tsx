// Sensor (mobile-design.md "Touch targets"): every pressable a primitive draws is at least 48 dp in
// both directions, counting `hitSlop`. The size comes from the style (`width` / `height` or
// `minWidth` / `minHeight`); a pressable with no height at all fails, because nothing then sets a
// floor. A primitive added to `index.ts` without a sample here fails the coverage test.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import type { ReactElement } from 'react'
import { StyleSheet } from 'react-native'
import { describe, expect, it } from 'vitest'
import sendPng from '../../assets/icons/send.png'
import workspacesPng from '../../assets/icons/workspaces.png'
import * as ui from './index'
import { touch } from './tokens'

const noop = (): void => {}

const SAMPLES: Record<string, ReactElement[]> = {
  Button: (['filled', 'tonal', 'outlined', 'text', 'deny'] as const).map((variant) => (
    <ui.Button key={variant} label="OK" variant={variant} onPress={noop} />
  )),
  IconButton: [
    <ui.IconButton key="i" glyph="x" label="Close" onPress={noop} />,
    <ui.IconButton key="j" icon={workspacesPng} dot="needs" label="Workspaces" onPress={noop} />
  ],
  KeyButton: [
    <ui.KeyButton key="k" label="Esc" name="Escape" onPress={noop} />,
    <ui.KeyButton key="l" label="Ctrl" name="Control" latched onPress={noop} />
  ],
  ListItem: [
    <ui.ListItem key="a" title="One line" onPress={noop} />,
    <ui.ListItem key="b" title="Two" supporting="lines" meta="2 min" onPress={noop} />
  ],
  NeedsCard: [
    <ui.NeedsCard
      key="n"
      status="Needs you"
      name="x"
      command="Bash: ls"
      age="2 min"
      accessibilityLabel="x"
      onPress={noop}
    />
  ],
  PhotoTile: [
    <ui.PhotoTile key="p" uri="file:///p.jpg" label="p.jpg" selected onPress={noop} />,
    <ui.PhotoTile key="q" uri="file:///q.jpg" label="q.jpg" selected={false} onPress={noop} />
  ],
  SegmentedButton: [
    <ui.SegmentedButton
      key="s"
      options={[
        { value: 'chat', label: 'Chat' },
        { value: 'terminal', label: 'Terminal' }
      ]}
      value="chat"
      onChange={noop}
    />
  ],
  Switch: [<ui.Switch key="s" label="Phone access" value onValueChange={noop} />],
  TextField: [<ui.TextField key="t" label="Folder" value="" onChangeText={noop} />],
  Dialog: [
    <ui.Dialog
      key="d"
      visible
      title="New session"
      onDismiss={noop}
      variant="sheet"
      actions={<ui.Button label="Launch" onPress={noop} />}
    >
      <ui.Chip label="Review" selected onPress={noop} />
    </ui.Dialog>
  ],
  Banner: [<ui.Banner key="b" lines={['Line']} actionLabel="Try again" onAction={noop} />],
  TopBar: [
    <ui.TopBar
      key="b"
      title="Sessions"
      leading={{ icon: workspacesPng, dot: 'working', label: 'Workspaces', onPress: noop }}
      trailing={[{ glyph: '+', label: 'New session', onPress: noop }]}
    />
  ],
  ActionButton: [<ui.ActionButton key="a" icon={sendPng} label="Send" onPress={noop} />],
  MessageBox: [
    <ui.MessageBox
      key="m"
      label="Message"
      value=""
      onChangeText={noop}
      maxRows={6}
      actions={<ui.ActionButton icon={sendPng} label="Send" onPress={noop} />}
    />
  ],
  Chip: [
    <ui.Chip key="c" label="Scratch" selected={false} onPress={noop} />,
    <ui.Chip key="t" label="Today" selected={false} toggle onPress={noop} />
  ],
  DayCell: [
    <ui.DayCell
      key="d"
      day={7}
      label="Monday, December 7, 2026"
      today={false}
      picked={false}
      disabled={false}
      onPress={noop}
    />,
    <ui.DayCell
      key="p"
      day={8}
      label="Tuesday, December 8, 2026"
      today
      picked
      disabled={false}
      onPress={noop}
    />,
    <ui.DayCell
      key="f"
      day={11}
      label="Friday, December 11, 2026"
      today={false}
      picked={false}
      disabled
      onPress={noop}
    />
  ],
  CheckRow: [
    <ui.CheckRow key="a" label="api" checked onPress={noop} />,
    <ui.CheckRow key="b" label="web" checked={false} endText="Global" onPress={noop} />,
    <ui.CheckRow key="c" label="db" checked={false} busy onPress={noop} />
  ],
  TagChip: [<ui.TagChip key="a" tag={{ name: 'api', color: 'red' }} onRemove={noop} />],
  ConnectionCard: [
    <ui.ConnectionCard
      key="c"
      tone="info"
      title="Can't reach the desktop"
      detail="It may be asleep."
      meta="Last contact 14:02"
      actionLabel="Try again"
      onAction={noop}
    />,
    <ui.ConnectionCard
      key="d"
      tone="error"
      title="Refused"
      detail={null}
      meta={null}
      actionLabel="Try again"
      onAction={noop}
    />
  ],
  StatePage: [
    <ui.StatePage
      key="p"
      title="This device was removed"
      detail="Pair again."
      actionLabel="Scan the code"
      onAction={noop}
    />
  ]
}

/** Components with nothing to press. */
const NOT_INTERACTIVE = new Set([
  'ActivityDots',
  'Text',
  'StatusMark',
  'ThemeProvider',
  'SafeAreaProvider',
  'ConnectedPill',
  'CountPill',
  'ProgressBar',
  'EmptyState',
  'SectionHeader',
  'PullIndicator',
  'PullScroll',
  'TagChipRow'
])
const HOOKS = new Set(['useColors', 'withAlpha', 'useSafeAreaInsets'])

interface Slop {
  top?: number
  bottom?: number
  left?: number
  right?: number
}

function touchArea(node: ReactTestInstance): { width: number | null; height: number | null } {
  const style = StyleSheet.flatten(node.props.style)
  // `minWidth: 0` is the layout trick that lets a row's text truncate, not a floor: it counts as unset.
  const num = (v: unknown): number | null => (typeof v === 'number' && v > 0 ? v : null)
  const slop = (typeof node.props.hitSlop === 'object' ? node.props.hitSlop : {}) as Slop
  const width = num(style.width) ?? num(style.minWidth)
  const height = num(style.height) ?? num(style.minHeight)
  return {
    width: width === null ? null : width + (slop.left ?? 0) + (slop.right ?? 0),
    height: height === null ? null : height + (slop.top ?? 0) + (slop.bottom ?? 0)
  }
}

// React 19's renderer commits inside `act`.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

async function targets(element: ReactElement): Promise<ReactTestInstance[]> {
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(element)
  })
  return (tree as ReactTestRenderer).root.findAll(
    (n) =>
      typeof n.type === 'string' &&
      (String(n.type) === 'Pressable' || String(n.type) === 'TextInput') &&
      n.props.accessible !== false
  )
}

describe('every primitive is covered', () => {
  it('has a sample for each exported component', () => {
    const exported = Object.keys(ui).filter((k) => !HOOKS.has(k) && !NOT_INTERACTIVE.has(k))
    expect(exported.sort()).toEqual(Object.keys(SAMPLES).sort())
  })
})

describe.each(Object.entries(SAMPLES))('%s', (_name, samples) => {
  it.each(samples.map((s, i) => [i, s] as const))(
    'sample %i: each touch target is at least 48 dp',
    async (_i, element) => {
      const found = await targets(element)
      expect(found.length).toBeGreaterThan(0)
      for (const node of found) {
        const { width, height } = touchArea(node)
        expect(height, 'a touch target needs a height or a minHeight').not.toBeNull()
        expect(height ?? 0).toBeGreaterThanOrEqual(touch.min)
        // A width left to the layout (a row that stretches) is allowed; a set one must reach 48 dp.
        if (width !== null) expect(width).toBeGreaterThanOrEqual(touch.min)
      }
    }
  )
})
