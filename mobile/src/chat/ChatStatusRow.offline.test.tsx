// While the desktop does not answer, the Chat status row draws no status as live (mobile-design.md):
// it says what the terminal's subtitle says, with no gold, no status mark and no `Terminal` button.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it } from 'vitest'
import type { RemoteSession } from '@shared/remote/protocol'
import { INITIAL_CONNECTION, useConnectionStore, type ConnectionState } from '../connection/state'
import { WORDS } from '../copy'
import { useBoardStore } from '../screens/boardStore'
import { darkColors } from '../ui/tokens'
import { ChatStatusRow } from './ChatStatusRow'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const T = 't1'
const card: RemoteSession = {
  id: '0f170000-0000-4000-8000-0000000000a1',
  sessionName: 'fix-auth',
  projectPath: '/p',
  status: 'NeedsAttention',
  column: 'needs-you',
  enteredColumnAt: 1,
  pid: 1,
  workspaceId: 'w',
  tagIds: [],
  terminalId: T
}

let tree: ReactTestRenderer | undefined
afterEach(() => {
  if (tree !== undefined) act(() => tree?.unmount())
  tree = undefined
})

const textIn = (node: ReactTestInstance | string): string =>
  typeof node === 'string' ? node : node.children.map(textIn).join('')
const flat = (style: unknown): Record<string, unknown> =>
  Object.assign(
    {},
    ...[style].flat(Infinity as 1).filter((s) => s !== null && typeof s === 'object')
  )

describe('the status row while the desktop does not answer', () => {
  it.each([
    ['noAnswer', WORDS.lastKnownScreen],
    ['connecting', WORDS.connecting]
  ] as Array<[ConnectionState, string]>)(
    '%s: reads %s, nothing gold, no Terminal button',
    (state, line) => {
      useBoardStore.getState().applySnapshot([card])
      useConnectionStore.setState({ ...INITIAL_CONNECTION, state })
      act(() => {
        tree = create(<ChatStatusRow terminalId={T} onTerminal={() => undefined} />)
      })
      const row = (tree as ReactTestRenderer).root.find(
        (n) => typeof n.type === 'string' && n.props.testID === 'chat-status-row'
      )
      expect(textIn(row)).toBe(line)
      const colours = row
        .findAll((n) => typeof n.type === 'string')
        .flatMap((n) => Object.values(flat(n.props.style)))
      expect(colours).not.toContain(darkColors.needsInk)
      expect(row.findAll((n) => String(n.type) === 'Pressable')).toEqual([])
    }
  )
})
