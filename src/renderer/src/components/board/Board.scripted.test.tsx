// Board — scripted sessions (ADR 0005, F18 Task 9): a scripted session in the store draws its card
// with the `Scripted` band (Column passes the flag to the card); a plain one draws none. Harness as
// in Board.planner.test.tsx.
import { describe, it, expect, afterEach, beforeEach } from 'vitest'
import { act } from 'react'
import { render, screen, within } from '@testing-library/react'
import { Board } from './Board'
import { boardStore } from '../../stores/boardStore'
import { watchUpdated } from '../../../../__fixtures__/watchEvents'

const BAND_TITLE = 'Scripted: the API and other sessions can type here'

beforeEach(() => {
  ;(window as unknown as { watch: unknown }).watch = {
    onEvents: () => () => {},
    onStatus: () => () => {}
  }
  ;(window as unknown as { attention: unknown }).attention = {
    onActivate: () => () => {},
    onReminder: () => () => {}
  }
})
afterEach(() => {
  act(() => {
    boardStore.setState({ sessionsById: {}, epoch: 0, coldLoaded: false, selectedId: null })
  })
})

describe('Board — the Scripted band', () => {
  it('a scripted session draws its card with the band; a plain one beside it has none', () => {
    act(() => {
      boardStore
        .getState()
        .applyWatchEvent(
          watchUpdated(1, 'scr', 'idle', 100, { status: 'WaitingForInput', scripted: true })
        )
      boardStore
        .getState()
        .applyWatchEvent(watchUpdated(2, 'plain', 'idle', 101, { status: 'WaitingForInput' }))
    })
    const { unmount } = render(<Board />)
    const scripted = screen.getByRole('button', { name: /s-scr/ })
    const plain = screen.getByRole('button', { name: /s-plain/ })
    expect(within(scripted).getByTitle(BAND_TITLE)).toHaveAttribute('data-scripted-band')
    expect(within(plain).queryByTitle(BAND_TITLE)).not.toBeInTheDocument()
    unmount()
  })
})
