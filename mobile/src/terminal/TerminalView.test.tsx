// The view protocol (spec §9 "Terminal"): `view` on focus, `view {terminalId: null}` on blur or
// when the app goes to the background; the frames for the viewed terminal reach the page.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { AppState } from '../ui/testing/reactNativeStub'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MainFrame, PhoneFrame } from '@shared/remote/protocol'
import { injected } from '../ui/testing/webViewStub'
import { TerminalView } from './TerminalView'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function rig(connected = true) {
  const sent: PhoneFrame[] = []
  const listeners = new Set<(f: MainFrame) => void>()
  const client = {
    send: (f: PhoneFrame): boolean => {
      sent.push(f)
      return true
    },
    onFrame: (l: (f: MainFrame) => void) => {
      listeners.add(l)
      return () => listeners.delete(l)
    }
  }
  const onData = vi.fn()
  const onExit = vi.fn()
  const onUnavailable = vi.fn()
  const onSelection = vi.fn()
  const element = (state: { connected: boolean }) => (
    <TerminalView
      terminalId="t1"
      client={client}
      connected={state.connected}
      exited={false}
      onData={onData}
      onExit={onExit}
      onUnavailable={onUnavailable}
      onSelection={onSelection}
    />
  )
  return {
    sent,
    client,
    onData,
    onExit,
    onUnavailable,
    onSelection,
    element,
    emit: (f: MainFrame) => listeners.forEach((l) => l(f)),
    connected
  }
}

async function mount(r: ReturnType<typeof rig>): Promise<ReactTestRenderer> {
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(r.element({ connected: r.connected }))
  })
  return tree as ReactTestRenderer
}

async function fromPage(tree: ReactTestRenderer, message: object): Promise<void> {
  const webView = tree.root.findByType('WebView' as never)
  await act(async () => {
    ;(webView.props.onMessage as (e: { nativeEvent: { data: string } }) => void)({
      nativeEvent: { data: JSON.stringify(message) }
    })
  })
}

describe('TerminalView', () => {
  beforeEach(() => {
    injected.length = 0
    AppState.emit('active')
  })

  it('sends no view before the page is ready', async () => {
    const r = rig()
    await mount(r)
    expect(r.sent).toEqual([])
  })

  it('sends view with the page size once it is ready (focus)', async () => {
    const r = rig()
    const tree = await mount(r)
    await fromPage(tree, { type: 'ready', cols: 50, rows: 20 })
    expect(r.sent).toEqual([{ type: 'view', terminalId: 't1', cols: 50, rows: 20 }])
  })

  it('sends view again when the size changes, so main resizes the pty', async () => {
    const r = rig()
    const tree = await mount(r)
    await fromPage(tree, { type: 'ready', cols: 50, rows: 20 })
    await fromPage(tree, { type: 'resize', cols: 50, rows: 12 })
    expect(r.sent.at(-1)).toEqual({ type: 'view', terminalId: 't1', cols: 50, rows: 12 })
  })

  it('sends view null when the app goes to the background, and the view again when it returns', async () => {
    const r = rig()
    const tree = await mount(r)
    await fromPage(tree, { type: 'ready', cols: 50, rows: 20 })
    await act(async () => AppState.emit('background'))
    expect(r.sent.at(-1)).toEqual({ type: 'view', terminalId: null, cols: 50, rows: 20 })
    await act(async () => AppState.emit('active'))
    expect(r.sent.at(-1)).toEqual({ type: 'view', terminalId: 't1', cols: 50, rows: 20 })
    void tree
  })

  it('sends view null when the screen goes away (blur)', async () => {
    const r = rig()
    const tree = await mount(r)
    await fromPage(tree, { type: 'ready', cols: 50, rows: 20 })
    await act(async () => tree.unmount())
    expect(r.sent.at(-1)).toEqual({ type: 'view', terminalId: null, cols: 50, rows: 20 })
  })

  it('does not view while the socket is not welcomed', async () => {
    const r = rig(false)
    const tree = await mount(r)
    await fromPage(tree, { type: 'ready', cols: 50, rows: 20 })
    expect(r.sent.filter((f) => f.type === 'view' && f.terminalId !== null)).toEqual([])
  })

  it('passes what the operator types to onData, and drops a message that fails the schema', async () => {
    const r = rig()
    const tree = await mount(r)
    await fromPage(tree, { type: 'data', data: 'ls' })
    await fromPage(tree, { type: 'eval', code: 'x' })
    expect(r.onData.mock.calls).toEqual([['ls']])
  })

  it('writes the snapshot and the output of the viewed terminal to the page, and nothing of another terminal', async () => {
    const r = rig()
    const tree = await mount(r)
    await fromPage(tree, { type: 'ready', cols: 50, rows: 20 })
    injected.length = 0
    r.emit({ type: 'terminal.snapshot', terminalId: 't1', data: 'screen' })
    r.emit({ type: 'terminal.output', terminalId: 't1', data: 'more' })
    r.emit({ type: 'terminal.output', terminalId: 'other', data: 'nope' })
    expect(injected).toEqual([
      'window.__cw && window.__cw.snapshot({"data":"screen"});true;',
      'window.__cw && window.__cw.write({"data":"more"});true;'
    ])
  })

  it('hands a long-press selection from the page to the screen', async () => {
    const r = rig()
    const tree = await mount(r)
    await fromPage(tree, { type: 'selection', text: 'git status' })
    expect(r.onSelection).toHaveBeenCalledWith('git status')
  })

  it('reports a page that could not measure its screen, and sends no view', async () => {
    const r = rig()
    const tree = await mount(r)
    await fromPage(tree, { type: 'unavailable' })
    expect(r.onUnavailable).toHaveBeenCalledTimes(1)
    expect(r.sent).toEqual([])
  })

  it('never views at a bogus size the page might post', async () => {
    const r = rig()
    const tree = await mount(r)
    await fromPage(tree, { type: 'ready', cols: 2, rows: 2 })
    expect(r.sent).toEqual([])
  })

  it('loads only its own local page: any other navigation is blocked', async () => {
    const r = rig()
    const tree = await mount(r)
    const webView = tree.root.findByType('WebView' as never)
    const allow = webView.props.onShouldStartLoadWithRequest as (e: { url: string }) => boolean
    expect(webView.props.originWhitelist).toEqual(['file://*'])
    expect(allow({ url: 'file:///terminal.html' })).toBe(true)
    expect(allow({ url: 'https://example.com/' })).toBe(false)
    expect(allow({ url: 'intent://x#Intent;end' })).toBe(false)
  })

  it('reports an exit of the viewed terminal', async () => {
    const r = rig()
    await mount(r)
    r.emit({ type: 'terminal.exit', terminalId: 't1', exitCode: 0 })
    r.emit({ type: 'terminal.exit', terminalId: 'other', exitCode: 1 })
    expect(r.onExit.mock.calls).toEqual([[0]])
  })
})
