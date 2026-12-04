import type { ILink, ILinkProvider, Terminal } from '@xterm/xterm'
import { describe, it, expect, vi } from 'vitest'
import { attachPathLinks } from './pathLinks'

// attachPathLinks: the terminal's path links end to end through the container's own mouse events
// (the click guard takes a Ctrl+click on a hovered path before xterm), and the detach.

interface Attached {
  container: HTMLElement
  open: ReturnType<typeof vi.fn>
  detach: () => void
  hoverPath: () => Promise<void>
}

function attach(): Attached {
  let provider: ILinkProvider | undefined
  const term = {
    buffer: { active: { getLine: () => ({ translateToString: () => 'see src/a.ts' }) } },
    registerLinkProvider: (p: ILinkProvider) => {
      provider = p
      return { dispose: () => undefined }
    }
  } as unknown as Terminal
  const container = document.createElement('div')
  const open = vi.fn(() => Promise.resolve({ ok: true as const, how: 'opened' as const }))
  const detach = attachPathLinks(term, container, 't-1', false, {
    check: () => Promise.resolve([0]),
    open,
    toastError: vi.fn()
  })
  const hoverPath = async (): Promise<void> => {
    const links = await new Promise<ILink[] | undefined>((res) => provider?.provideLinks(1, res))
    links?.[0]?.hover?.(new MouseEvent('mousemove'), 'src/a.ts')
  }
  return { container, open, detach, hoverPath }
}

const ctrlPress = (): MouseEvent =>
  new MouseEvent('mousedown', { button: 0, ctrlKey: true, cancelable: true })

describe('attachPathLinks', () => {
  it('a Ctrl+press on a hovered path opens it and is taken from xterm', async () => {
    const a = attach()
    await a.hoverPath()
    const press = ctrlPress()
    a.container.dispatchEvent(press)
    expect(a.open).toHaveBeenCalledWith('t-1', 'src/a.ts')
    expect(press.defaultPrevented).toBe(true)
  })

  it('after the detach, a Ctrl+press on a hovered path does nothing', async () => {
    const a = attach()
    await a.hoverPath()
    a.detach()
    const press = ctrlPress()
    a.container.dispatchEvent(press)
    expect(a.open).not.toHaveBeenCalled()
    expect(press.defaultPrevented).toBe(false)
  })
})
