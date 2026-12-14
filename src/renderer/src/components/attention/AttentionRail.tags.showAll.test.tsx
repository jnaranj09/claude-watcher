// "Show all tags" (2026-12-14): its chip line opens the row's tag picker on a click, as a peek's
// chips do. Before, only a peek laid the chip button over its chips, so with "Show all tags" on a
// click on a chip did nothing. jsdom `unit` project.
import { afterEach, beforeEach, describe, it, expect } from 'vitest'
import { act, type JSX } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { resetRailStores } from '../../test/railHarness'
import { AttentionRail } from './AttentionRail'
import { boardStore } from '../../stores/boardStore'
import { tagsStore } from '../../stores/tagsStore'
import { settingsStore } from '../../stores/settingsStore'
import { DEFAULT_SETTINGS } from '../../../../shared/schemas/settings'
import type { Tag } from '../../../../shared/ipc/contract'
import { watchUpdated } from '../../../../__fixtures__/watchEvents'

const PENDING: Tag = { id: 't-pending', name: 'pending', color: 'amber', workspaceId: null }

function Rail(): JSX.Element {
  return <AttentionRail onActivateSession={() => {}} onSetSessionTags={() => {}} />
}

beforeEach(() => {
  resetRailStores()
  act(() => {
    tagsStore.getState().hydrate([PENDING])
    settingsStore
      .getState()
      .hydrate({ ...DEFAULT_SETTINGS, showAllTagsByWorkspace: { default: true } })
    boardStore
      .getState()
      .applyWatchEvent(watchUpdated(1, 'tagged', 'working', 10, { tagIds: ['t-pending'] }))
  })
})
let unmount: (() => void) | undefined
afterEach(() => {
  unmount?.()
  unmount = undefined
})

describe('AttentionRail — Show all tags: the chip line opens the picker', () => {
  it('a click on the chip line opens the tag picker under the chips, with no peek open', async () => {
    unmount = render(<Rail />).unmount
    expect(screen.getByTestId('rail-row-tags')).toBeInTheDocument()
    const edit = screen.getByRole('button', { name: 'Add or remove tags for s-tagged' })
    await userEvent.click(edit)
    expect(edit).toHaveAttribute('aria-expanded', 'true')
    expect(edit).toHaveAttribute('aria-controls', screen.getByTestId('rail-tag-picker').id)
  })

  it('Escape closes the picker and hands focus back to the chip line', async () => {
    unmount = render(<Rail />).unmount
    const edit = screen.getByTestId('rail-tags-edit')
    await userEvent.click(edit)
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByTestId('rail-tag-picker')).not.toBeInTheDocument()
    expect(edit).toHaveFocus()
  })
})
