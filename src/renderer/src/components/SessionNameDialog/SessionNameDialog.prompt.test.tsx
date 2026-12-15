// F8 — the desktop launch dialog with a template prompt (spec 2026-12-14, Renderer: desktop launch,
// Machine 2): Ready (preview, one field per parameter, the hint once dirty, Cancel | Skip prompt |
// Create), Broken (the danger Callout, Skip prompt is the submit, no Create) and None (today's
// dialog). Enter is a REAL key press (`userEvent.type(field, '{Enter}')`), so the test proves the
// greyed Create still submits the form and the handler refuses.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SessionNameDialog, type SessionNameDialogProps } from './SessionNameDialog'

// The setup file runs no RTL cleanup: each test unmounts what it rendered.
let unmount: (() => void) | undefined
afterEach(() => {
  unmount?.()
  unmount = undefined
})

const READY: NonNullable<SessionNameDialogProps['prompt']> = {
  kind: 'ready',
  text: 'Work on help desk ticket $1. Reply in $2.',
  params: [
    { label: 'Ticket', pattern: 'HD-[0-9]+', maxLength: 20 },
    { label: 'Language', pattern: null, maxLength: 200 }
  ]
}

function setup(props: Partial<SessionNameDialogProps> = {}): {
  onSubmit: ReturnType<typeof vi.fn>
  onCancel: ReturnType<typeof vi.fn>
} {
  const onSubmit = vi.fn()
  const onCancel = vi.fn()
  ;({ unmount } = render(
    <SessionNameDialog initialName="helpdesk" onSubmit={onSubmit} onCancel={onCancel} {...props} />
  ))
  return { onSubmit, onCancel }
}

const byTestId = (id: string): HTMLElement => screen.getByTestId(id)
const hint = (): HTMLElement | null => screen.queryByTestId('session-name-prompt-hint')

describe('SessionNameDialog — a ready prompt', () => {
  it('shows the preview, one labelled field per parameter, and Cancel | Skip prompt | Create', () => {
    setup({ prompt: READY })
    expect(screen.getByText('Initial prompt')).toBeInTheDocument()
    expect(byTestId('session-name-prompt-preview')).toHaveTextContent(READY.text)
    expect(screen.getByLabelText('$1 Ticket')).toBe(byTestId('session-name-arg-0'))
    expect(screen.getByLabelText('$2 Language')).toBe(byTestId('session-name-arg-1'))
    const buttons = screen.getAllByRole('button').map((b) => b.textContent)
    expect(buttons).toEqual(['Cancel', 'Skip prompt', 'Create'])
    const skip = byTestId('session-name-skip') as HTMLButtonElement
    expect(skip.type).toBe('button')
    expect(skip.dataset['variant']).toBe('secondary')
    const create = byTestId('session-name-confirm') as HTMLButtonElement
    expect(create.type).toBe('submit')
    expect(create.dataset['variant']).toBe('primary')
    // Greyed, not native-disabled: Enter must still reach the submit handler.
    expect(create).toHaveAttribute('aria-disabled', 'true')
    expect(create.disabled).toBe(false)
    expect(hint()).not.toBeInTheDocument()
  })

  it('Enter with an empty value sends nothing and shows the first problem', async () => {
    const user = userEvent.setup()
    const { onSubmit } = setup({ prompt: READY })
    await user.type(byTestId('session-name-arg-0'), '{Enter}')
    expect(onSubmit).not.toHaveBeenCalled()
    expect(hint()).toHaveTextContent('$1 Ticket is empty. Fill every value, or press Skip prompt.')
  })

  it('the hint shows once a value field was edited and names the first problem', async () => {
    const user = userEvent.setup()
    setup({ prompt: READY })
    await user.type(byTestId('session-name-arg-0'), 'nope')
    expect(hint()).toHaveTextContent('$1 Ticket does not match its pattern.')
    await user.clear(byTestId('session-name-arg-0'))
    await user.type(byTestId('session-name-arg-0'), 'HD-1')
    expect(hint()).toHaveTextContent(
      '$2 Language is empty. Fill every value, or press Skip prompt.'
    )
  })

  it('valid values + Enter submits run with the args', async () => {
    const user = userEvent.setup()
    const { onSubmit } = setup({ prompt: READY })
    await user.type(byTestId('session-name-arg-0'), 'HD-4211')
    await user.type(byTestId('session-name-arg-1'), 'Spanish')
    expect(byTestId('session-name-confirm')).not.toHaveAttribute('aria-disabled')
    expect(hint()).not.toBeInTheDocument()
    await user.type(byTestId('session-name-arg-1'), '{Enter}')
    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(onSubmit).toHaveBeenCalledWith('helpdesk', { kind: 'run', args: ['HD-4211', 'Spanish'] })
  })

  it('a blank Any text value keeps Create greyed; Enter sends nothing and shows the empty hint', async () => {
    const user = userEvent.setup()
    const { onSubmit } = setup({ prompt: READY })
    await user.type(byTestId('session-name-arg-0'), 'HD-4211')
    await user.type(byTestId('session-name-arg-1'), '   ')
    expect(byTestId('session-name-confirm')).toHaveAttribute('aria-disabled', 'true')
    await user.type(byTestId('session-name-arg-1'), '{Enter}')
    expect(onSubmit).not.toHaveBeenCalled()
    expect(hint()).toHaveTextContent(
      '$2 Language is empty. Fill every value, or press Skip prompt.'
    )
  })

  it('Skip prompt sends skip and is type="button"', async () => {
    const user = userEvent.setup()
    const { onSubmit } = setup({ prompt: READY })
    await user.click(byTestId('session-name-skip'))
    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(onSubmit).toHaveBeenCalledWith('helpdesk', { kind: 'skip' })
  })

  it('busyAction skip: Skip prompt reads Starting… and is busy, Create is disabled, Cancel stays live', () => {
    setup({ prompt: READY, busy: true, busyAction: 'skip', busyLabel: 'Starting…' })
    const skip = byTestId('session-name-skip') as HTMLButtonElement
    expect(skip).toHaveTextContent('Starting…')
    expect(skip).toHaveAttribute('aria-busy', 'true')
    const create = byTestId('session-name-confirm') as HTMLButtonElement
    expect(create.disabled).toBe(true)
    expect(create).toHaveTextContent('Create')
    expect(create).not.toHaveAttribute('aria-busy')
    expect((byTestId('session-name-cancel') as HTMLButtonElement).disabled).toBe(false)
  })

  it('busyAction run: Create reads Starting…, Skip prompt is disabled', () => {
    setup({ prompt: READY, busy: true, busyAction: 'run', busyLabel: 'Starting…' })
    expect(byTestId('session-name-confirm')).toHaveTextContent('Starting…')
    expect(byTestId('session-name-confirm')).toHaveAttribute('aria-busy', 'true')
    const skip = byTestId('session-name-skip') as HTMLButtonElement
    expect(skip.disabled).toBe(true)
    expect(skip).toHaveTextContent('Skip prompt')
  })

  it('a ready prompt with no parameters launches with args []', async () => {
    const user = userEvent.setup()
    const { onSubmit } = setup({ prompt: { kind: 'ready', text: 'Triage the queue.', params: [] } })
    expect(byTestId('session-name-confirm')).not.toHaveAttribute('aria-disabled')
    await user.type(byTestId('session-name-input'), '{Enter}')
    expect(onSubmit).toHaveBeenCalledWith('helpdesk', { kind: 'run', args: [] })
  })
})

describe('SessionNameDialog — a broken prompt', () => {
  it('shows the danger Callout and Cancel | Skip prompt (the submit), no Create', () => {
    setup({ prompt: { kind: 'broken' } })
    expect(byTestId('session-name-prompt-broken')).toHaveTextContent(
      "This template's prompt is missing: its shortcut is gone or no longer fits. Fix it in Templates, or start without it."
    )
    expect(screen.queryByTestId('session-name-confirm')).not.toBeInTheDocument()
    expect(screen.queryByTestId('session-name-arg-0')).not.toBeInTheDocument()
    const skip = byTestId('session-name-skip') as HTMLButtonElement
    expect(skip.type).toBe('submit')
    expect(skip.dataset['variant']).toBe('primary')
    const buttons = screen.getAllByRole('button').map((b) => b.textContent)
    expect(buttons).toEqual(['Cancel', 'Skip prompt'])
  })

  it('Enter in the name field sends skip', async () => {
    const user = userEvent.setup()
    const { onSubmit } = setup({ prompt: { kind: 'broken' } })
    await user.type(byTestId('session-name-input'), '{Enter}')
    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(onSubmit).toHaveBeenCalledWith('helpdesk', { kind: 'skip' })
  })
})

describe('SessionNameDialog — no prompt', () => {
  it('is today’s dialog: no prompt parts, Create calls onSubmit with the name only', async () => {
    const user = userEvent.setup()
    const { onSubmit } = setup()
    expect(screen.queryByText('Initial prompt')).not.toBeInTheDocument()
    expect(screen.queryByTestId('session-name-skip')).not.toBeInTheDocument()
    await user.type(byTestId('session-name-input'), '{Enter}')
    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(onSubmit.mock.calls[0]).toEqual(['helpdesk'])
  })
})
