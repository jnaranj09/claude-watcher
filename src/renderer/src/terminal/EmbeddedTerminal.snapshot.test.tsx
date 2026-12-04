// EmbeddedTerminal — the screen snapshot (spec 2026-11-25 §3). Main sends `{type:'snapshot'}` as
// the first message of a (re)attached terminal: the xterm is reset, the snapshot is written, and
// the write is ACKed like an output chunk (the snapshot counts toward flow control).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act } from 'react'
import { screen } from '@testing-library/react'
import { renderTracked, unmountRendered } from '../test/renderComponent'
import {
  capturedTerminals,
  deliverPort,
  lastOpenToken,
  stubTerminalBridge
} from '../test/terminalHarness'
import { EmbeddedTerminal } from './EmbeddedTerminal'

vi.mock('@xterm/xterm', async () => (await import('../test/terminalHarness')).xtermMock())

beforeEach(() => {
  stubTerminalBridge()
})

afterEach(() => {
  unmountRendered()
})

describe('EmbeddedTerminal — snapshot message', () => {
  it('resets the terminal, writes the snapshot after the reset, and ACKs it once rendered', () => {
    renderTracked(<EmbeddedTerminal terminalId="t-1" />)
    const { port1 } = deliverPort('t-1', lastOpenToken())
    const term = capturedTerminals[0]!
    const calls: string[] = []
    vi.spyOn(term, 'reset').mockImplementation(() => {
      calls.push('reset')
    })
    vi.spyOn(term, 'write').mockImplementation((data, cb) => {
      calls.push(`write:${String(data)}`)
      cb?.()
    })
    const post = vi.spyOn(port1, 'postMessage')

    act(() => {
      port1.onmessage?.(new MessageEvent('message', { data: { type: 'snapshot', data: 'SCREEN' } }))
    })

    expect(calls).toEqual(['reset', 'write:SCREEN'])
    expect(post).toHaveBeenCalledWith({ type: 'ack' })
    expect(post).toHaveBeenCalledTimes(1)
  })

  it('a snapshot does not flip the pane to dead', () => {
    renderTracked(<EmbeddedTerminal terminalId="t-1" />)
    const { port1 } = deliverPort('t-1', lastOpenToken())
    act(() => {
      port1.onmessage?.(new MessageEvent('message', { data: { type: 'snapshot', data: 'x' } }))
    })
    expect(screen.queryByTestId('dead-terminal')).not.toBeInTheDocument()
  })
})
