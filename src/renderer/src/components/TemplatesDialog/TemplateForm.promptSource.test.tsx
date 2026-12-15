// The template form's prompt source: New prompt | Shortcut (F8). Harness as in
// TemplatesDialog.scope.test.tsx.
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { act } from 'react'
import { click, flush, q, renderComponent, type RenderResult } from '../../test/renderComponent'
import { chooseOption, optionValues, selectedValue } from '../../test/selectHarness'
import { SessionsDialog } from '../SessionsDialog/SessionsDialog'
import { templatesStore } from '../../stores/templatesStore'
import { shortcutsStore } from '../../stores/shortcutsStore'
import { workspacesStore } from '../../stores/workspacesStore'
import { DEFAULT_WORKSPACE_ID } from '../../../../shared/schemas/workspace'
import type { Shortcut, Template, Workspace } from '../../../../shared/ipc/contract'
import { dialogToast } from '../../test/toasts'
import { templateErrorMessage } from './templateForm'

const W1: Workspace = { id: 'w1', name: 'Ops', color: 'blue', defaultCwd: null }
const rule = (label: string, pattern: string | null): Shortcut['params'][number] => ({
  label,
  pattern,
  maxLength: 50
})
const sc = (over: Partial<Shortcut>): Shortcut => ({
  id: 's',
  name: 'Shortcut',
  alias: 'sc',
  text: 'hello',
  workspaceId: null,
  favorite: false,
  params: [],
  ...over
})
const FITS = sc({
  id: 'fits',
  name: 'Ticket',
  alias: 'tk',
  text: 'Work on $1 in $2',
  params: [rule('Ticket', '^[A-Z]+-\\d+$'), rule('Notes', null)]
})
const REST = sc({ id: 'rest', name: 'Rest', alias: 'rs', text: 'all $*' })
const OPS_ONLY = sc({ id: 'ops', name: 'Ops', alias: 'op', text: 'ops stuff', workspaceId: 'w1' })

const base = {
  cwd: '/c',
  model: null,
  permissionMode: null,
  effort: null,
  favorite: false
}
const INLINE: Template = {
  ...base,
  id: 'inl',
  name: 'inline-one',
  workspaceId: null,
  initialPrompt: null,
  promptShortcutId: null,
  params: []
}
const LINKED: Template = { ...INLINE, id: 'lnk', name: 'linked-one', promptShortcutId: 'fits' }
const BROKEN: Template = { ...INLINE, id: 'brk', name: 'broken-one', promptShortcutId: 'gone' }
const OPS_LINKED: Template = {
  ...INLINE,
  id: 'opl',
  name: 'ops-linked',
  workspaceId: 'w1',
  promptShortcutId: 'ops'
}

let cleanup: (() => void) | undefined
let save: ReturnType<typeof vi.fn>

beforeEach(() => {
  save = vi.fn((req: Template) => {
    const saved = { ...req, id: req.id ?? 'new' }
    return Promise.resolve({ saved, templates: [saved] })
  })
  ;(window as unknown as { templates: unknown }).templates = {
    list: vi.fn(() => Promise.resolve([])),
    save,
    remove: vi.fn()
  }
  ;(window as unknown as { launch: unknown }).launch = {
    pickDirectory: vi.fn(() => Promise.resolve('/home/op/blog'))
  }
  act(() => {
    templatesStore.getState().hydrate([INLINE, LINKED, BROKEN, OPS_LINKED])
    shortcutsStore.getState().hydrate([FITS, REST, OPS_ONLY])
    workspacesStore.setState({
      activeId: DEFAULT_WORKSPACE_ID,
      workspaces: [
        { id: DEFAULT_WORKSPACE_ID, name: 'Default', color: 'slate', defaultCwd: null },
        W1
      ],
      loaded: true
    })
  })
})
afterEach(() => {
  cleanup?.()
  cleanup = undefined
  act(() => {
    templatesStore.getState().hydrate([])
    shortcutsStore.getState().hydrate([])
    workspacesStore.setState({ activeId: DEFAULT_WORKSPACE_ID, workspaces: [], loaded: false })
  })
  vi.restoreAllMocks()
})

function render(): RenderResult {
  const r = renderComponent(
    <SessionsDialog page="templates" onPageChange={() => {}} onClose={vi.fn()} />
  )
  cleanup = r.unmount
  return r
}
function open(r: RenderResult, id: string): void {
  click(q(r, `[data-template-id="${id}"]`))
}
function type(el: HTMLTextAreaElement | HTMLInputElement, value: string): void {
  const proto =
    el instanceof HTMLTextAreaElement ? window.HTMLTextAreaElement : window.HTMLInputElement
  const setter = Object.getOwnPropertyDescriptor(proto.prototype, 'value')?.set
  act(() => {
    setter?.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const has = (_r: RenderResult, sel: string): boolean => document.querySelector(sel) !== null
const txt = (sel: string): string | null | undefined => document.querySelector(sel)?.textContent

describe('TemplateForm prompt source', () => {
  it('offers the New prompt | Shortcut radio pair; an inline template opens on New prompt', () => {
    const r = render()
    open(r, 'inl')
    expect(q<HTMLInputElement>(r, '[data-testid="template-source-inline"]').checked).toBe(true)
    expect(q<HTMLInputElement>(r, '[data-testid="template-source-shortcut"]').checked).toBe(false)
    expect(has(r, '[data-testid="template-prompt"]')).toBe(true)
  })

  it('lists only qualifying shortcuts as <name> · <alias>', () => {
    const r = render()
    open(r, 'inl')
    click(q(r, '[data-testid="template-source-shortcut"]'))
    expect(optionValues(r.container, 'template-shortcut')).toEqual(['none', 'fits'])
    act(() => q(r, '[data-testid="template-shortcut"]').click())
    expect(
      document.querySelector('[data-testid="template-shortcut-option-fits"]')?.textContent
    ).toBe('Ticket · tk')
  })

  it('with nothing qualifying: no Select, and the hint starts "No shortcut fits this template."', () => {
    act(() => shortcutsStore.getState().hydrate([REST]))
    const r = render()
    open(r, 'inl')
    click(q(r, '[data-testid="template-source-shortcut"]'))
    expect(has(r, '[data-testid="template-shortcut"]')).toBe(false)
    expect(txt('[data-testid="template-shortcut-hint"]')).toMatch(
      /^No shortcut fits this template\./
    )
  })

  it('previews the text and the $n label lines, Any text marked, with the warning', () => {
    const r = render()
    open(r, 'inl')
    click(q(r, '[data-testid="template-source-shortcut"]'))
    chooseOption(r.container, 'template-shortcut', 'fits')
    expect(txt('[data-testid="template-shortcut-text"]')).toBe('Work on $1 in $2')
    const preview = txt('[data-testid="template-shortcut-preview"]') ?? ''
    expect(preview).toContain('$1 Ticket')
    expect(preview).not.toContain('$1 Ticket · Any text')
    expect(preview).toContain('$2 Notes · Any text')
    expect(txt('[data-testid="template-shortcut-any-hint"]')).toBe(
      'Any text lets an API caller or the paired phone write this part of the prompt.'
    )
  })

  it('keeps Save disabled with nothing selected, and says why once dirty', () => {
    const r = render()
    open(r, 'inl')
    click(q(r, '[data-testid="template-source-shortcut"]'))
    expect(q<HTMLButtonElement>(r, '[data-testid="template-save"]').disabled).toBe(true)
    expect(txt('[data-testid="template-hint"]')).toBe('Pick a shortcut, or switch to New prompt.')
  })

  it('flipping the radio keeps the typed inline text', () => {
    const r = render()
    open(r, 'inl')
    type(q<HTMLTextAreaElement>(r, '[data-testid="template-prompt"]'), 'Fix $1')
    click(q(r, '[data-testid="template-source-shortcut"]'))
    expect(has(r, '[data-testid="template-prompt"]')).toBe(false)
    click(q(r, '[data-testid="template-source-inline"]'))
    expect(q<HTMLTextAreaElement>(r, '[data-testid="template-prompt"]').value).toBe('Fix $1')
  })

  it('saves only the link: initialPrompt null, params []', async () => {
    const r = render()
    open(r, 'inl')
    type(q<HTMLTextAreaElement>(r, '[data-testid="template-prompt"]'), 'Fix $1')
    click(q(r, '[data-testid="template-source-shortcut"]'))
    chooseOption(r.container, 'template-shortcut', 'fits')
    click(q(r, '[data-testid="template-save"]'))
    await flush()
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'inl',
        initialPrompt: null,
        params: [],
        promptShortcutId: 'fits'
      })
    )
  })

  it('a linked template opens on Shortcut with its shortcut selected', () => {
    const r = render()
    open(r, 'lnk')
    expect(q<HTMLInputElement>(r, '[data-testid="template-source-shortcut"]').checked).toBe(true)
    expect(selectedValue(r.container, 'template-shortcut')).toBe('fits')
    expect(has(r, '[data-testid="template-link-broken"]')).toBe(false)
  })

  it('a workspace change clears a selection that no longer qualifies', () => {
    act(() => workspacesStore.setState({ activeId: 'w1' }))
    const r = render()
    open(r, 'opl')
    expect(selectedValue(r.container, 'template-shortcut')).toBe('ops')
    chooseOption(r.container, 'template-scope', DEFAULT_WORKSPACE_ID)
    expect(selectedValue(r.container, 'template-shortcut')).toBe('none')
  })

  it('a workspace change keeps a selection that still qualifies', () => {
    const r = render()
    open(r, 'lnk')
    chooseOption(r.container, 'template-scope', 'w1')
    expect(selectedValue(r.container, 'template-shortcut')).toBe('fits')
  })

  it('a broken link opens on Shortcut, nothing selected, with the danger Callout', () => {
    const r = render()
    open(r, 'brk')
    expect(q<HTMLInputElement>(r, '[data-testid="template-source-shortcut"]').checked).toBe(true)
    expect(selectedValue(r.container, 'template-shortcut')).toBe('none')
    const callout = document.querySelector('[data-testid="template-link-broken"]')
    expect(callout?.getAttribute('data-callout-tone')).toBe('danger')
    expect(callout?.textContent).toContain(
      'The shortcut this template used is gone or no longer fits. Pick another shortcut or write a new prompt.'
    )
  })

  it('shows the copy for prompt_shortcut_invalid', async () => {
    const r = render()
    open(r, 'lnk')
    chooseOption(r.container, 'template-scope', 'w1')
    save.mockRejectedValueOnce(new Error('prompt_shortcut_invalid'))
    click(q(r, '[data-testid="template-save"]'))
    await flush()
    expect(dialogToast('sessions')).toMatchObject({
      kind: 'error',
      title: 'That shortcut no longer fits this template. Pick another one.'
    })
    expect(templateErrorMessage(new Error('prompt_shortcut_invalid'))).toBe(
      'That shortcut no longer fits this template. Pick another one.'
    )
  })
})
