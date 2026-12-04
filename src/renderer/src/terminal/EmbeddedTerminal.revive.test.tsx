// EmbeddedTerminal — a dead pane whose terminal the PHONE respawned in place (`sessions.newInPlace`,
// spec 2026-11-25 §8): main spawns a fresh pty under the same terminal id and pushes
// `CH.launchCorrelated`. The desktop pane must re-open into that pty instead of staying dead. A
// correlation for another terminal, or for a pane that is not dead, does nothing.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act } from 'react'
import { screen } from '@testing-library/react'
import { renderTracked, unmountRendered } from '../test/renderComponent'
import { stubTerminalBridge } from '../test/terminalHarness'
import { EmbeddedTerminal } from './EmbeddedTerminal'

vi.mock('@xterm/xterm', async () => (await import('../test/terminalHarness')).xtermMock())
vi.mock('@xterm/addon-fit', async () => (await import('../test/terminalHarness')).fitAddonMock())

let fakes: ReturnType<typeof stubTerminalBridge>
let correlated: Array<(e: { terminalId: string; sessionId: string }) => void> = []

beforeEach(() => {
  fakes = stubTerminalBridge()
  correlated = []
  ;(window as unknown as { launch: unknown }).launch = {
    onCorrelated: (cb: (e: { terminalId: string; sessionId: string }) => void) => {
      correlated.push(cb)
      return () => void (correlated = correlated.filter((c) => c !== cb))
    }
  }
})
afterEach(() => {
  unmountRendered()
  delete (window as unknown as { launch?: unknown }).launch
  vi.restoreAllMocks()
})

const exitInfo = { terminalId: 't-1', exitCode: 0 }

describe('EmbeddedTerminal — respawned in place by the phone', () => {
  it('a dead pane re-opens when its terminal is correlated again', () => {
    renderTracked(<EmbeddedTerminal terminalId="t-1" />)
    act(() => fakes.emitExit(exitInfo))
    const opens = fakes.open.mock.calls.length
    expect(screen.getByTestId('embedded-terminal')).toBeInTheDocument()

    act(() => correlated.forEach((cb) => cb({ terminalId: 't-1', sessionId: 's-2' })))

    expect(fakes.open.mock.calls.length).toBe(opens + 1)
  })

  it('a live pane, or another terminal, is left alone', () => {
    renderTracked(<EmbeddedTerminal terminalId="t-1" />)
    const opens = fakes.open.mock.calls.length
    act(() => correlated.forEach((cb) => cb({ terminalId: 't-1', sessionId: 's-1' }))) // not dead
    act(() => fakes.emitExit(exitInfo))
    act(() => correlated.forEach((cb) => cb({ terminalId: 'other', sessionId: 's-9' })))
    expect(fakes.open.mock.calls.length).toBe(opens)
  })
})
