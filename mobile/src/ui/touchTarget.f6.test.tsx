// F6 additions to the touch-target sensor (touchTarget.test.tsx stays as it is): CheckRow, a
// removable TagChip and a toggle Chip are at least 48 dp, with the same measuring as that file.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import type { ReactElement } from 'react'
import { StyleSheet } from 'react-native'
import { describe, expect, it } from 'vitest'
import { CheckRow } from './CheckRow'
import { Chip } from './Chip'
import { TagChip } from './TagChip'
import { touch } from './tokens'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const noop = (): void => {}

const SAMPLES: Record<string, ReactElement> = {
  CheckRow: <CheckRow label="api" checked onPress={noop} />,
  'removable TagChip': <TagChip tag={{ name: 'api', color: 'red' }} onRemove={noop} />,
  'Chip toggle': <Chip label="Today" selected={false} toggle onPress={noop} />
}

async function targets(element: ReactElement): Promise<ReactTestInstance[]> {
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(element)
  })
  return (tree as ReactTestRenderer).root.findAll(
    (n) =>
      typeof n.type === 'string' && String(n.type) === 'Pressable' && n.props.accessible !== false
  )
}

describe.each(Object.entries(SAMPLES))('%s', (_name, element) => {
  it('each touch target is at least 48 dp', async () => {
    const found = await targets(element)
    expect(found.length).toBeGreaterThan(0)
    for (const node of found) {
      const style = StyleSheet.flatten(node.props.style)
      const num = (v: unknown): number | null => (typeof v === 'number' && v > 0 ? v : null)
      const height = num(style.height) ?? num(style.minHeight)
      const width = num(style.width) ?? num(style.minWidth)
      expect(height).not.toBeNull()
      expect(height ?? 0).toBeGreaterThanOrEqual(touch.min)
      if (width !== null) expect(width).toBeGreaterThanOrEqual(touch.min)
    }
  })
})
