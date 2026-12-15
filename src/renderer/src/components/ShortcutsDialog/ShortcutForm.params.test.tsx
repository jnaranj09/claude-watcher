// F8 — the shortcut form's parameter rules: rows follow the text's `$n`, all-empty rows save
// `params: []`, a half-filled set blocks Save, "Used by templates" and the `shortcut_in_use` copy.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act } from 'react'
import { renderComponent, type RenderResult } from '../../test/renderComponent'
import { ShortcutsDialog } from './ShortcutsDialog'
import { shortcutsStore } from '../../stores/shortcutsStore'
import { templatesStore } from '../../stores/templatesStore'
import { workspacesStore } from '../../stores/workspacesStore'
import { settingsStore } from '../../stores/settingsStore'
import { DEFAULT_WORKSPACE_ID } from '../../../../shared/schemas/workspace'
import { DEFAULT_SETTINGS } from '../../../../shared/schemas/settings'
import type { Template } from '../../../../shared/schemas/template'
import { dialogToast } from '../../test/toasts'

const SC = {
  id: 'sc-1',
  name: 'help desk',
  alias: 'ht',
  text: 'Work on $1 in $2',
  workspaceId: null,
  favorite: false,
  params: [
    { label: 'Ticket', pattern: '[A-Z]+-\\d+', maxLength: 200 },
    { label: 'Language', pattern: null, maxLength: 200 }
  ]
}
const TPL = (id: string, name: string, promptShortcutId: string | null): Template => ({
  id,
  name,
  cwd: '/x',
  model: null,
  permissionMode: null,
  effort: null,
  workspaceId: null,
  initialPrompt: null,
  promptShortcutId,
  params: [],
  favorite: false
})

let saveMock: ReturnType<typeof vi.fn>
let removeMock: ReturnType<typeof vi.fn>
let cleanup: (() => void) | undefined

function setShortcut(s: typeof SC | (Omit<typeof SC, 'params'> & { params: never[] })): void {
  shortcutsStore.setState({ shortcuts: [s as typeof SC], loaded: true })
}

beforeEach(() => {
  saveMock = vi.fn(() => Promise.resolve({ saved: SC, shortcuts: [SC] }))
  removeMock = vi.fn(() => Promise.resolve([]))
  ;(window as unknown as { shortcuts: unknown }).shortcuts = {
    list: vi.fn(() => Promise.resolve([SC])),
    save: saveMock,
    remove: removeMock
  }
  ;(window as unknown as { settings: unknown }).settings = {
    get: vi.fn(() => Promise.resolve({ ...DEFAULT_SETTINGS })),
    set: vi.fn(() => Promise.resolve({ ...DEFAULT_SETTINGS }))
  }
  settingsStore.getState().hydrate({ ...DEFAULT_SETTINGS })
  setShortcut(SC)
  templatesStore.setState({ templates: [], loaded: true })
})
afterEach(() => {
  cleanup?.()
  cleanup = undefined
  act(() => shortcutsStore.getState().hydrate([]))
  act(() => templatesStore.setState({ templates: [], loaded: false }))
  act(() =>
    workspacesStore.setState({ activeId: DEFAULT_WORKSPACE_ID, workspaces: [], loaded: false })
  )
  vi.restoreAllMocks()
})

const byId = (id: string): HTMLElement | null => document.querySelector(`[data-testid="${id}"]`)
function click(el: Element | null): void {
  act(() => {
    el?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}
function type(el: Element | null, value: string): void {
  act(() => {
    const input = el as HTMLInputElement | HTMLTextAreaElement
    const proto =
      input instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
function open(): RenderResult {
  const r = renderComponent(<ShortcutsDialog onClose={() => {}} />)
  cleanup = r.unmount
  click(byId('shortcut-select-sc-1'))
  return r
}
const rowCount = (): number =>
  document.querySelectorAll('[data-testid="shortcut-param-row"]').length
const saveDisabled = (): boolean => (byId('shortcut-save') as HTMLButtonElement).disabled

describe('ShortcutForm parameters', () => {
  it('rows follow the text: one per $n, typed rows kept', () => {
    open()
    expect(rowCount()).toBe(2)
    expect((byId('shortcut-param-label-1') as HTMLInputElement).value).toBe('Ticket')
    type(byId('shortcut-text-input'), 'Work on $1')
    expect(rowCount()).toBe(1)
    expect((byId('shortcut-param-label-1') as HTMLInputElement).value).toBe('Ticket')
    type(byId('shortcut-text-input'), 'no placeholder')
    expect(rowCount()).toBe(0)
    expect(byId('shortcut-params-hint')).toBeNull()
  })

  it('shows the Parameters hint when the text has a $n', () => {
    open()
    expect(byId('shortcut-params-hint')?.textContent).toContain(
      'Parameters apply when a template uses this shortcut.'
    )
  })

  it('all rows empty saves params: []', async () => {
    setShortcut({ ...SC, params: [] })
    open()
    expect(rowCount()).toBe(2)
    type(byId('shortcut-name-input'), 'renamed')
    expect(saveDisabled()).toBe(false)
    await act(async () => {
      byId('shortcut-save')?.click()
    })
    expect(saveMock).toHaveBeenCalledWith(expect.objectContaining({ params: [] }))
  })

  it('a complete set saves the rules (Any text is null, empty max is 200)', async () => {
    open()
    type(byId('shortcut-param-max-1'), '30')
    await act(async () => {
      byId('shortcut-save')?.click()
    })
    expect(saveMock).toHaveBeenCalledWith(
      expect.objectContaining({
        params: [
          { label: 'Ticket', pattern: '[A-Z]+-\\d+', maxLength: 30 },
          { label: 'Language', pattern: null, maxLength: 200 }
        ]
      })
    )
  })

  it('a new placeholder adds an empty row and blocks Save', () => {
    open()
    type(byId('shortcut-text-input'), 'Work on $1 in $2 with $3')
    expect(rowCount()).toBe(3)
    expect(saveDisabled()).toBe(true)
    expect(byId('shortcut-hint')?.textContent).toBe(
      'Give every parameter a label and a pattern (or Any text), or leave all of them empty.'
    )
  })

  it('lists the templates that use it, with the Any text sentence', () => {
    templatesStore.setState({
      templates: [
        TPL('t1', 'Help desk triage', 'sc-1'),
        TPL('t2', 'Other', null),
        TPL('t3', 'B', 'sc-1')
      ],
      loaded: true
    })
    open()
    expect(byId('shortcut-used-by')?.textContent).toBe(
      'Used by templates: Help desk triage, B. Their API and phone launches accept any text for the Any text parameters.'
    )
  })

  it('no Any text sentence without an Any text parameter; no line when nothing uses it', () => {
    setShortcut({
      ...SC,
      params: [SC.params[0] as never, { ...SC.params[1], pattern: 'x' } as never]
    } as never)
    templatesStore.setState({ templates: [TPL('t1', 'A', 'sc-1')], loaded: true })
    open()
    expect(byId('shortcut-used-by')?.textContent).toBe('Used by templates: A.')
  })

  it('a refused save says shortcut_in_use in its copy', async () => {
    saveMock.mockRejectedValueOnce(new Error('shortcut_in_use'))
    open()
    type(byId('shortcut-name-input'), 'renamed')
    await act(async () => {
      byId('shortcut-save')?.click()
    })
    expect(dialogToast('shortcuts')).toMatchObject({
      kind: 'error',
      title: 'A template that uses this shortcut would no longer fit. Change that template first.'
    })
  })

  it('a refused delete says shortcut_in_use in its copy', async () => {
    removeMock.mockRejectedValueOnce(new Error('shortcut_in_use'))
    open()
    click(byId('shortcut-delete'))
    await act(async () => {
      byId('shortcut-delete')?.click()
    })
    expect(dialogToast('shortcuts')).toMatchObject({
      kind: 'error',
      title: 'A template uses this shortcut. Change or delete that template first.'
    })
  })
})
