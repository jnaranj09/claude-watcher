// Chip toggle (F6 spec, Phone): a checkbox with `checked`, so pressing the picked chip clears it.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it } from 'vitest'
import { Chip } from './Chip'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

async function pressable(el: React.JSX.Element): Promise<Record<string, unknown>> {
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(el)
  })
  return (tree as ReactTestRenderer).root.find((n) => String(n.type) === 'Pressable').props
}

describe('Chip toggle', () => {
  it('toggle is a checkbox with checked', async () => {
    const p = await pressable(<Chip label="Today" selected toggle onPress={() => {}} />)
    expect(p.accessibilityRole).toBe('checkbox')
    expect(p.accessibilityState).toEqual({ checked: true })
  })

  it('without toggle it stays a radio with selected', async () => {
    const p = await pressable(<Chip label="Today" selected onPress={() => {}} />)
    expect(p.accessibilityRole).toBe('radio')
    expect(p.accessibilityState).toEqual({ selected: true })
  })
})
