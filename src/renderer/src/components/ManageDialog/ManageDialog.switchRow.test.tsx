// `ManageDialog.SwitchRow` (F18 final review F13): the shell's one switch row, used by the
// Templates, Memory and Goals forms instead of three copies of the same rules. Its word names the
// switch; it starts a field block at the section gap, or sits under its field with `follows`.
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { cssRule, readCss } from '../../test/cssRule'
import { ManageDialog } from './ManageDialog'

const SHEET = 'components/ManageDialog/ManageDialog.module.css'

describe('ManageDialog.SwitchRow', () => {
  it('its word names the switch, and a click on the word flips it', async () => {
    const onChange = vi.fn()
    render(
      <ManageDialog.SwitchRow
        id="sw"
        testId="sw"
        label="Scripted"
        checked={false}
        onChange={onChange}
      />
    )
    await userEvent.click(screen.getByText('Scripted'))
    expect(screen.getByRole('switch', { name: 'Scripted' })).toBeInTheDocument()
    expect(onChange).toHaveBeenCalledWith(true)
  })

  it('starts a field block at the section gap; `follows` sits at the field gap', () => {
    expect(cssRule(SHEET, '.switchRow')).toMatch(
      /margin-top:\s*calc\(var\(--gap-section\) - var\(--gap-field\)\)/
    )
    expect(cssRule(SHEET, '.switchRow[data-follows]')).toMatch(/margin-top:\s*0/)
  })

  it.each([
    ['components/TemplatesDialog/TemplatesDialog.module.css', ['.switchRow', '.switchLabel']],
    ['components/MemoryDialog/MemoryDialog.module.css', ['.switchRow', '.switchLabel']],
    ['components/GoalsDialog/GoalsDialog.module.css', ['.saveToFile', '.saveToFileLabel']]
  ])('%s keeps no copy of the row', (file, classes) => {
    const css = readCss(file)
    for (const cls of classes) expect(css).not.toMatch(new RegExp(`\\${cls}\\s*\\{`))
  })
})
