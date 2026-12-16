// Terminal line height: the setting reaches xterm at creation and re-applies to every LIVE
// terminal (options.lineHeight + a re-fit) without recreating it or its pty (terminal.md / F3).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act } from 'react'
import { renderTracked, unmountRendered } from '../test/renderComponent'
import {
  capturedTerminals,
  fitAddons,
  stubTerminalBridge,
  type TerminalFakes
} from '../test/terminalHarness'
import { EmbeddedTerminal } from './EmbeddedTerminal'
import { settingsStore } from '../stores/settingsStore'
import { DEFAULT_SETTINGS } from '../../../shared/schemas/settings'

vi.mock('@xterm/xterm', async () => (await import('../test/terminalHarness')).xtermMock())
vi.mock('@xterm/addon-fit', async () => (await import('../test/terminalHarness')).fitAddonMock())
vi.mock('@xterm/addon-webgl', async () =>
  (await import('../test/terminalHarness')).webglAddonMock()
)

let fakes: TerminalFakes

beforeEach(() => {
  fakes = stubTerminalBridge()
  // jsdom has no layout: give the pane a box, or the fit path (rightly) does nothing.
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(800)
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(400)
})

afterEach(() => {
  unmountRendered()
  act(() => settingsStore.getState().hydrate({ ...DEFAULT_SETTINGS }))
  vi.restoreAllMocks()
})

describe('EmbeddedTerminal — line height', () => {
  it('a new terminal starts at the stored line height', () => {
    act(() => settingsStore.getState().applyPatch({ terminalLineHeight: 1.4 }))
    renderTracked(<EmbeddedTerminal terminalId="t-1" />)
    expect(capturedTerminals[0]?.options.lineHeight).toBe(1.4)
  })

  it('a change re-applies to every open terminal and re-fits it, without a new terminal or pty', () => {
    renderTracked(<EmbeddedTerminal terminalId="t-1" />)
    renderTracked(<EmbeddedTerminal terminalId="t-2" />)
    expect(capturedTerminals).toHaveLength(2)
    expect(capturedTerminals.map((t) => t.options.lineHeight)).toEqual([1, 1])
    const opens = fakes.open.mock.calls.length
    const fitsBefore = fitAddons.map((f) => f.fit.mock.calls.length)

    act(() => settingsStore.getState().applyPatch({ terminalLineHeight: 1.6 }))

    expect(capturedTerminals).toHaveLength(2)
    expect(capturedTerminals.map((t) => t.options.lineHeight)).toEqual([1.6, 1.6])
    expect(fakes.open.mock.calls.length).toBe(opens)
    fitAddons.forEach((f, i) => {
      expect(f.fit.mock.calls.length).toBeGreaterThan(fitsBefore[i] ?? 0)
    })
  })
})
