// F8 — App wiring of the template prompt: the create name prompt resolves the picked template's
// prompt from the templates and shortcuts stores, asks for its values, and launches `run` with
// them (spec 2026-12-14 "Renderer: desktop launch"). The dialog's own states live in
// SessionNameDialog.prompt.test.tsx.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act } from 'react'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { flush, unmountRendered } from './test/renderComponent'
import { renderApp, resetBoardView, stubAppBridges } from './test/appHarness'
import { templatesStore } from './stores/templatesStore'
import { shortcutsStore } from './stores/shortcutsStore'
import type { Template } from '../../shared/ipc/contract'
import type { Shortcut } from '../../shared/schemas/shortcut'

const LINKED: Template = {
  id: 'tpl-p',
  name: 'triage',
  cwd: '/home/op/helpdesk',
  model: null,
  permissionMode: null,
  effort: null,
  workspaceId: null,
  initialPrompt: null,
  promptShortcutId: 'sc-1',
  params: [],
  favorite: false
}
const SC: Shortcut = {
  id: 'sc-1',
  name: 'triage',
  alias: 'tr',
  text: 'Triage ticket $1.',
  workspaceId: null,
  favorite: false,
  params: [{ label: 'Ticket', pattern: null, maxLength: 200 }]
}

let launchFromTemplate: ReturnType<typeof vi.fn>

beforeEach(() => {
  resetBoardView()
  launchFromTemplate = vi.fn(() =>
    Promise.resolve({ terminalId: 'launch-term-tpl', workspaceId: 'default' })
  )
  stubAppBridges({
    launch: { launchFromTemplate },
    templates: { list: vi.fn(() => Promise.resolve([LINKED])) },
    shortcuts: { list: vi.fn(() => Promise.resolve([SC])), save: vi.fn(), remove: vi.fn() }
  })
})

afterEach(() => {
  unmountRendered()
  act(() => {
    templatesStore.getState().hydrate([])
    shortcutsStore.getState().hydrate([])
  })
  vi.restoreAllMocks()
})

describe('App — the template prompt in the name prompt', () => {
  it('a template linked to a shortcut asks for its values and launches run with them', async () => {
    const user = userEvent.setup()
    await renderApp()
    await user.click(screen.getByTestId('header-new-session'))
    await user.click(screen.getByTestId('menu-template'))
    expect(screen.getByTestId('session-name-prompt-preview')).toHaveTextContent('Triage ticket $1.')
    await user.type(screen.getByLabelText('$1 Ticket'), 'HD-7{Enter}')
    await flush(3)
    expect(launchFromTemplate).toHaveBeenCalledWith({
      templateId: 'tpl-p',
      name: 'triage',
      prompt: { kind: 'run', args: ['HD-7'] }
    })
  })

  it('a template whose shortcut is gone shows the broken state; Skip prompt launches skip', async () => {
    const user = userEvent.setup()
    await renderApp()
    act(() => shortcutsStore.getState().hydrate([]))
    await user.click(screen.getByTestId('header-new-session'))
    await user.click(screen.getByTestId('menu-template'))
    expect(screen.getByTestId('session-name-prompt-broken')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Skip prompt' }))
    await flush(3)
    expect(launchFromTemplate).toHaveBeenCalledWith({
      templateId: 'tpl-p',
      name: 'triage',
      prompt: { kind: 'skip' }
    })
  })
})
