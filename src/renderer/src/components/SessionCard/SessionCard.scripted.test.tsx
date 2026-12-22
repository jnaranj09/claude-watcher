// Scripted sessions (ADR 0005, F18 Task 9): a scripted card carries a dark `Scripted` band on top
// (bot icon + the word, a `title` saying who can type there); a plain card has none. The band's
// colours are the lit pair, read from the stylesheet (design.md "Testing CSS").
import { describe, it, expect, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { SessionCard, type SessionCardProps } from './SessionCard'
import { cssRule } from '../../test/cssRule'

function props(overrides: Partial<SessionCardProps> = {}): SessionCardProps {
  return {
    variant: 'hero',
    sessionName: 'pm-worker-2',
    projectPath: '~/work/api',
    status: 'idle',
    accent: 'working',
    pid: 2523826,
    ...overrides
  }
}

let unmount: (() => void) | undefined
afterEach(() => {
  unmount?.()
  unmount = undefined
})

describe('SessionCard: the Scripted band', () => {
  it('a scripted card draws the band with the word, the bot icon and its exact title', () => {
    ;({ unmount } = render(<SessionCard {...props({ scripted: true })} />))
    const band = screen.getByTitle('Scripted: the API and other sessions can type here')
    expect(band).toHaveAttribute('data-scripted-band')
    expect(band).toHaveTextContent(/^Scripted$/)
    // The bot icon: lucide `bot`'s antenna path, drawn by the app's LucideIcon.
    expect(band.innerHTML).toContain('M12 8V4H8')
  })

  it('the band comes before the card name', () => {
    ;({ unmount } = render(<SessionCard {...props({ scripted: true })} />))
    const band = screen.getByTitle('Scripted: the API and other sessions can type here')
    const name = screen.getByTestId('session-name')
    expect(band.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('a card without scripted draws no band', () => {
    ;({ unmount } = render(<SessionCard {...props()} />))
    expect(
      screen.queryByTitle('Scripted: the API and other sessions can type here')
    ).not.toBeInTheDocument()
    expect(screen.queryByText('Scripted')).not.toBeInTheDocument()
  })

  it('the band paints the lit pair: --text-primary fill, --text-on-lit text', () => {
    const body = cssRule('components/SessionCard/SessionCard.module.css', '.scriptedBand')
    expect(body).toMatch(/background:\s*var\(--text-primary\)/)
    expect(body).toMatch(/(^|[^-])color:\s*var\(--text-on-lit\)/)
  })
})
