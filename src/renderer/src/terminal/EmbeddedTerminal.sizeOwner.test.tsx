// EmbeddedTerminal — size ownership (spec 2026-11-25 §4). While the phone owns the pty size, main
// pushes `{owner: 'phone', cols, rows}`: the xterm takes those cols×rows instead of its fit size,
// `Sized for phone` shows above it, and the ResizeObserver path keeps reporting the DESKTOP's size
// (it never fits the xterm). When the desktop owns the size again the xterm fits the pane. A push
// for another terminal is ignored. (Where the narrow view sits and how it scrolls is CSS: drive.)
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act } from 'react'
import { screen } from '@testing-library/react'
import { renderTracked, unmountRendered } from '../test/renderComponent'
import { capturedTerminals, fitAddons, stubTerminalBridge } from '../test/terminalHarness'
import { EmbeddedTerminal } from './EmbeddedTerminal'
import { REMOTE_TERMS } from '../copy/terms'

vi.mock('@xterm/xterm', async () => (await import('../test/terminalHarness')).xtermMock())
vi.mock('@xterm/addon-fit', async () => (await import('../test/terminalHarness')).fitAddonMock())

let fakes: ReturnType<typeof stubTerminalBridge>
/** The ResizeObserver callbacks the component registered: calling one is a pane resize. */
let paneResized: Array<() => void> = []

beforeEach(() => {
  fakes = stubTerminalBridge()
  paneResized = []
  ;(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
    constructor(cb: () => void) {
      paneResized.push(cb)
    }
    observe = vi.fn()
    unobserve = vi.fn()
    disconnect = vi.fn()
  }
  // jsdom has no layout: give the pane a box, or the fit path (rightly) does nothing.
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(800)
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(400)
})

afterEach(() => {
  unmountRendered()
  vi.restoreAllMocks()
})

describe('EmbeddedTerminal — size owner', () => {
  it('the phone owns: the xterm takes the phone size and the pane says so', () => {
    renderTracked(<EmbeddedTerminal terminalId="t-1" />)
    const term = capturedTerminals[0]!
    const resize = vi.spyOn(term, 'resize')
    fitAddons[0]!.fit.mockClear()
    expect(screen.queryByText(REMOTE_TERMS.sizedForPhone)).not.toBeInTheDocument()

    act(() => fakes.emitSizeOwner({ terminalId: 't-1', owner: 'phone', cols: 40, rows: 20 }))

    expect(resize).toHaveBeenCalledWith(40, 20)
    expect(fitAddons[0]!.fit).not.toHaveBeenCalled()
    expect(screen.getByText(REMOTE_TERMS.sizedForPhone)).toBeInTheDocument()
    expect(screen.getByTestId('embedded-terminal')).toHaveAttribute('data-size-owner', 'phone')
  })

  it('the desktop owns again: the label goes and the xterm fits the pane', () => {
    renderTracked(<EmbeddedTerminal terminalId="t-1" />)
    act(() => fakes.emitSizeOwner({ terminalId: 't-1', owner: 'phone', cols: 40, rows: 20 }))
    fitAddons[0]!.fit.mockClear()

    act(() => fakes.emitSizeOwner({ terminalId: 't-1', owner: 'desktop', cols: 200, rows: 50 }))

    expect(screen.queryByText(REMOTE_TERMS.sizedForPhone)).not.toBeInTheDocument()
    expect(screen.getByTestId('embedded-terminal')).toHaveAttribute('data-size-owner', 'desktop')
    expect(fitAddons[0]!.fit).toHaveBeenCalled()
  })

  it('a pane resize while the phone owns reports the size the pane could fit and never fits the xterm', () => {
    renderTracked(<EmbeddedTerminal terminalId="t-1" />)
    act(() => fakes.emitSizeOwner({ terminalId: 't-1', owner: 'phone', cols: 40, rows: 20 }))
    fitAddons[0]!.fit.mockClear()
    fakes.resize.mockClear()
    fitAddons[0]!.proposeDimensions.mockReturnValue({ cols: 150, rows: 33 })

    act(() => paneResized.forEach((cb) => cb()))

    expect(fakes.resize).toHaveBeenCalledWith('t-1', 150, 33)
    expect(fitAddons[0]!.fit).not.toHaveBeenCalled()
  })

  it('ignores a push for another terminal', () => {
    renderTracked(<EmbeddedTerminal terminalId="t-1" />)
    const resize = vi.spyOn(capturedTerminals[0]!, 'resize')
    act(() => fakes.emitSizeOwner({ terminalId: 't-2', owner: 'phone', cols: 40, rows: 20 }))
    expect(resize).not.toHaveBeenCalled()
    expect(screen.queryByText(REMOTE_TERMS.sizedForPhone)).not.toBeInTheDocument()
  })

  it('stops listening when it unmounts', () => {
    renderTracked(<EmbeddedTerminal terminalId="t-1" />)
    unmountRendered()
    expect(fakes.sizeOwnerListeners()).toBe(0)
  })
})
