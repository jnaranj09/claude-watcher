// Spec 2026-12-21 "Global Constraints": the guarded send's core constants hold the spec's values.
import { describe, it, expect } from 'vitest'
import * as c from './constants'

describe('send constants', () => {
  it('match the spec', () => {
    expect({ ...c }).toEqual({
      SEND_QUIET_MS: 500,
      SEND_CONFIRM_MS: 1500,
      SEND_CONFIRM_POLL_MS: 50,
      SEND_TESTED_CLAUDE: ['2.1'],
      DIALOG_MARKERS: ['Send or clear your message to answer', 'esc to cancel'],
      DIALOG_MARKER_ROWS: 8,
      SEND_STATUSES: ['WaitingForInput', 'YourTurn', 'Working']
    })
  })
})
