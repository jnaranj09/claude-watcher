// The rail's two picker triggers (2026-12-09: the `+ tag` pill gave way to the chips themselves):
// a peek's chip button and an untagged row's toggle. Each names the picker it opens, gets focus
// back on Escape, and the picker survives the last tag being unticked from the chips.
import { afterEach, beforeEach, describe, it, expect } from 'vitest'
import { act, type JSX } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { resetRailStores } from '../../test/railHarness'
import { AttentionRail } from './AttentionRail'
import { boardStore } from '../../stores/boardStore'
import { tagsStore } from '../../stores/tagsStore'
import type { Tag } from '../../../../shared/ipc/contract'
import { watchUpdated } from '../../../../__fixtures__/watchEvents'

const DEPLOY: Tag = { id: 't-deploy', name: 'deploy', color: 'amber', workspaceId: null }

/** Applies a tag change to the board, as main's echo would. */
function setTags(sessionId: string, tagIds: string[]): void {
  act(() => {
    boardStore.getState().applyWatchEvent(watchUpdated(2, sessionId, 'working', 10, { tagIds }))
  })
}

function Rail(): JSX.Element {
  return <AttentionRail onActivateSession={() => {}} onSetSessionTags={setTags} />
}

beforeEach(() => {
  resetRailStores()
  act(() => {
    tagsStore.getState().hydrate([DEPLOY])
    boardStore
      .getState()
      .applyWatchEvent(watchUpdated(1, 'tagged', 'working', 10, { tagIds: ['t-deploy'] }))
  })
})
let unmount: (() => void) | undefined
afterEach(() => {
  unmount?.()
  unmount = undefined
})

describe('AttentionRail — the picker triggers', () => {
  it('the chip button names the picker it opens (aria-controls) and says it is open', async () => {
    unmount = render(<Rail />).unmount
    await userEvent.click(screen.getByTestId('rail-tags-peek'))
    const edit = screen.getByRole('button', { name: 'Add or remove tags for s-tagged' })
    expect(edit).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(edit)
    expect(edit).toHaveAttribute('aria-expanded', 'true')
    expect(edit).toHaveAttribute('aria-controls', screen.getByTestId('rail-tag-picker').id)
  })

  it('a second click on the chips closes the picker (the chip button is inside its anchor)', async () => {
    unmount = render(<Rail />).unmount
    await userEvent.click(screen.getByTestId('rail-tags-peek'))
    const edit = screen.getByTestId('rail-tags-edit')
    await userEvent.click(edit)
    expect(screen.getByTestId('rail-tag-picker')).toBeInTheDocument()
    // A real click's mousedown must count as inside, or it closes the list and the click reopens it.
    await userEvent.click(edit)
    expect(screen.queryByTestId('rail-tag-picker')).not.toBeInTheDocument()
  })

  it('unticking the last tag from the chips ends the peek; the picker stays, under the toggle', async () => {
    unmount = render(<Rail />).unmount
    const toggle = screen.getByTestId('rail-tags-peek')
    await userEvent.click(toggle)
    await userEvent.click(screen.getByTestId('rail-tags-edit'))
    await userEvent.click(screen.getByTestId('rail-tag-picker-row-t-deploy'))
    expect(screen.queryByTestId('rail-tags-panel')).not.toBeInTheDocument()
    expect(screen.getByTestId('rail-tag-picker')).toBeInTheDocument()
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByTestId('rail-tag-picker')).not.toBeInTheDocument()
    expect(toggle).toHaveFocus()
  })

  it('a first tag ticked again after that does not bring the peek back on its own', async () => {
    unmount = render(<Rail />).unmount
    await userEvent.click(screen.getByTestId('rail-tags-peek'))
    await userEvent.click(screen.getByTestId('rail-tags-edit'))
    await userEvent.click(screen.getByTestId('rail-tag-picker-row-t-deploy'))
    await userEvent.click(screen.getByTestId('rail-tag-picker-row-t-deploy'))
    expect(screen.queryByTestId('rail-tags-panel')).not.toBeInTheDocument()
    expect(screen.getByTestId('rail-tag-picker')).toBeInTheDocument()
  })

  it("an untagged row's toggle keeps its title while the picker is open, and gets focus back on Escape", async () => {
    setTags('tagged', [])
    unmount = render(<Rail />).unmount
    const toggle = screen.getByRole('button', { name: 'Add tags to s-tagged' })
    await userEvent.click(toggle)
    expect(toggle).toHaveAttribute('title', 'Add tags to s-tagged')
    expect(screen.getByTestId('rail-tag-picker-row-t-deploy')).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    expect(toggle).toHaveFocus()
  })
})
