// The parameter row's layout (final review of F8): one visible "Any text" per row, and a Max
// length column wide enough for its 3 digits.
import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { ParamRows } from './ParamRows'
import type { ParamDraft } from './paramDrafts'
import { cssRule } from '../../test/cssRule'

const rows: ParamDraft[] = [
  { label: 'Ticket', pattern: 'x', maxLength: '', anyText: false },
  { label: 'Lang', pattern: '', maxLength: '200', anyText: true }
]

describe('ParamRows layout', () => {
  it('an Any text row says Any text once, on its switch, which keeps that name', () => {
    render(<ParamRows rows={rows} onChange={() => {}} testIdPrefix="shortcut" />)
    const anyRow = screen.getAllByTestId('shortcut-param-row')[1] as HTMLElement
    expect(within(anyRow).getAllByText(/Any text/)).toHaveLength(1)
    expect(screen.getAllByRole('switch', { name: 'Any text' })).toHaveLength(2)
  })

  it('the Max length column fits 3 digits plus the field insets, not a bare 5ch', () => {
    expect(cssRule('components/ParamRows/ParamRows.module.css', '.row')).toMatch(
      /grid-template-columns: 2\.5ch 1fr 1\.6fr calc\(4ch \+ 2 \* var\(--inset-item-x\)\) auto;/
    )
  })
})
