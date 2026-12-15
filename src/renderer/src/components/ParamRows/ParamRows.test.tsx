import { describe, it, expect, vi, afterEach } from 'vitest'
import { act } from 'react'
import { renderComponent } from '../../test/renderComponent'
import { ParamRows } from './ParamRows'
import type { ParamDraft } from './paramDrafts'

let cleanup: (() => void) | undefined
afterEach(() => {
  cleanup?.()
  cleanup = undefined
})

const rows: ParamDraft[] = [
  { label: 'Ticket', pattern: 'x', maxLength: '', anyText: false },
  { label: 'Lang', pattern: '', maxLength: '', anyText: true }
]
const byId = (id: string): HTMLElement | null => document.querySelector(`[data-testid="${id}"]`)

function render(onChange: (next: ParamDraft[]) => void = () => {}): void {
  const r = renderComponent(<ParamRows rows={rows} onChange={onChange} testIdPrefix="shortcut" />)
  cleanup = r.unmount
}

describe('ParamRows', () => {
  it('an Any text row has no Pattern field and shows the warning under it', () => {
    render()
    expect(byId('shortcut-param-pattern-1')).not.toBeNull()
    expect(byId('shortcut-param-pattern-2')).toBeNull()
    expect(byId('shortcut-param-any-hint-2')?.textContent).toBe(
      'Any text lets an API caller or the paired phone write this part of the prompt.'
    )
    expect(byId('shortcut-param-any-hint-1')).toBeNull()
  })
  it('Max length shows the placeholder 200', () => {
    render()
    expect(byId('shortcut-param-max-1')?.getAttribute('placeholder')).toBe('200')
  })
  it('the switch turns Any text on for its row', () => {
    const onChange = vi.fn()
    render(onChange)
    act(() => {
      byId('shortcut-param-any-1')?.click()
    })
    expect(onChange).toHaveBeenCalledWith([{ ...rows[0], anyText: true }, rows[1]])
  })
})
