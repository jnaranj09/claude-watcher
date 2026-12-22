// Scripted sessions (ADR 0005, F18 Task 9): the template form's two switches, `Scripted` and
// `Can send to sessions`, each with its hint, after `Initial prompt`. A switch that is on sends its
// key as `true`; off sends no key at all (absent is the one "off" form). Harness as in
// TemplateForm.promptSource.test.tsx.
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { act } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SessionsDialog } from '../SessionsDialog/SessionsDialog'
import { templatesStore } from '../../stores/templatesStore'
import { shortcutsStore } from '../../stores/shortcutsStore'
import { workspacesStore } from '../../stores/workspacesStore'
import { DEFAULT_WORKSPACE_ID } from '../../../../shared/schemas/workspace'
import type { Template } from '../../../../shared/ipc/contract'

const SCRIPTED_HINT =
  'The API and sessions that can send may type a message into this session, only while its prompt is empty. A draft or a question is never touched.'
const CAN_SEND_HINT = 'This session gets a tool that types a message into a scripted session.'

const PLAIN: Template = {
  id: 'plain',
  name: 'plain-one',
  cwd: '/c',
  model: null,
  permissionMode: null,
  effort: null,
  favorite: false,
  workspaceId: null,
  initialPrompt: null,
  promptShortcutId: null,
  params: []
}
const FLAGGED: Template = {
  ...PLAIN,
  id: 'flagged',
  name: 'flagged-one',
  scripted: true,
  canSend: true
}

let save: ReturnType<typeof vi.fn>
let unmount: (() => void) | undefined

beforeEach(() => {
  save = vi.fn((req: Template) => {
    const saved = { ...req, id: req.id ?? 'new', favorite: false }
    return Promise.resolve({ saved, templates: [saved] })
  })
  ;(window as unknown as { templates: unknown }).templates = {
    list: vi.fn(() => Promise.resolve([])),
    save,
    remove: vi.fn()
  }
  act(() => {
    templatesStore.getState().hydrate([PLAIN, FLAGGED])
    shortcutsStore.getState().hydrate([])
    workspacesStore.setState({
      activeId: DEFAULT_WORKSPACE_ID,
      workspaces: [{ id: DEFAULT_WORKSPACE_ID, name: 'Default', color: 'slate', defaultCwd: null }],
      loaded: true
    })
  })
})
afterEach(() => {
  unmount?.()
  unmount = undefined
  act(() => {
    templatesStore.getState().hydrate([])
    workspacesStore.setState({ activeId: DEFAULT_WORKSPACE_ID, workspaces: [], loaded: false })
  })
  vi.restoreAllMocks()
})

async function openTemplate(name: string): Promise<ReturnType<typeof userEvent.setup>> {
  const user = userEvent.setup()
  ;({ unmount } = render(
    <SessionsDialog page="templates" onPageChange={() => {}} onClose={vi.fn()} />
  ))
  await user.click(screen.getByRole('button', { name: new RegExp(`^${name}`) }))
  return user
}

describe('TemplateForm: the Scripted and Can send to sessions switches', () => {
  it('draws both switches, off, with their exact labels and hints, after Initial prompt', async () => {
    await openTemplate('plain-one')
    const scripted = screen.getByRole('switch', { name: 'Scripted' })
    const canSend = screen.getByRole('switch', { name: 'Can send to sessions' })
    expect(scripted).not.toBeChecked()
    expect(canSend).not.toBeChecked()
    expect(screen.getByText(SCRIPTED_HINT)).toBeInTheDocument()
    expect(screen.getByText(CAN_SEND_HINT)).toBeInTheDocument()
    const prompt = screen.getByText('Initial prompt')
    expect(prompt.compareDocumentPosition(scripted) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(
      scripted.compareDocumentPosition(canSend) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
  })

  it('turning both on and saving sends scripted: true and canSend: true', async () => {
    const user = await openTemplate('plain-one')
    await user.click(screen.getByRole('switch', { name: 'Scripted' }))
    await user.click(screen.getByRole('switch', { name: 'Can send to sessions' }))
    await user.click(screen.getByTestId('template-save'))
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0]?.[0]).toMatchObject({ id: 'plain', scripted: true, canSend: true })
  })

  it('Scripted alone sends scripted and no canSend key', async () => {
    const user = await openTemplate('plain-one')
    await user.click(screen.getByRole('switch', { name: 'Scripted' }))
    await user.click(screen.getByTestId('template-save'))
    const sent = save.mock.calls[0]?.[0] as Record<string, unknown>
    expect(sent).toMatchObject({ scripted: true })
    expect(sent).not.toHaveProperty('canSend')
  })

  it('a saved template reopens with both switches on', async () => {
    await openTemplate('flagged-one')
    expect(screen.getByRole('switch', { name: 'Scripted' })).toBeChecked()
    expect(screen.getByRole('switch', { name: 'Can send to sessions' })).toBeChecked()
  })

  it('turning both off and saving sends neither key (absent, never false)', async () => {
    const user = await openTemplate('flagged-one')
    await user.click(screen.getByRole('switch', { name: 'Scripted' }))
    await user.click(screen.getByRole('switch', { name: 'Can send to sessions' }))
    await user.click(screen.getByTestId('template-save'))
    const sent = save.mock.calls[0]?.[0] as Record<string, unknown>
    expect(sent).not.toHaveProperty('scripted')
    expect(sent).not.toHaveProperty('canSend')
  })
})
