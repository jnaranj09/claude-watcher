// The terminal on screen (spec §9 "Terminal"): xterm.js in a WebView, fed by the frames main sends
// for the viewed terminal. This view sends `view` on focus (page ready, connection up, app in the
// foreground) and `view {terminalId: null}` on blur or when the app goes to the background; a `view`
// always gets a `terminal.snapshot` back (possibly empty), which resets and redraws the page.
// What the operator types comes back through `onData`. xterm is imperative: nothing of the screen
// is React state (the bytes go straight to the page); only ready and size are.
import { Asset } from 'expo-asset'
import { useCallback, useEffect, useRef, useState, type ComponentType, type Ref } from 'react'
import { AppState } from 'react-native'
import { WebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview'
import type { MainFrame } from '@shared/remote/protocol'
import type { Client } from '../connection/client'
import { WORDS } from '../copy'
import { useColors } from '../ui/theme'
import terminalHtml from '../../assets/terminal.html'
import { pageScript, parsePageMessage, type PageCommand } from './bridge'

export interface TerminalViewProps {
  terminalId: string
  client: Pick<Client, 'send' | 'onFrame'>
  /** The socket is welcomed. While false the screen is frozen and input is off. */
  connected: boolean
  /** The pty ended (`terminal.exit`): input is off. */
  exited: boolean
  /** Bumped when the pty was started again in place: the view is sent again for the new screen. */
  restartKey?: number
  onData: (data: string) => void
  onExit: (exitCode: number) => void
  /** The page could not measure its screen: no view is sent (a failure line, never a made-up size). */
  onUnavailable: () => void
  /** A long-press selection ended (its text) or was cleared (`''`). */
  onSelection?: (text: string) => void
  /** Bumped to clear the page's selection (after Copy). */
  clearSelectionKey?: number
  /** The Chat view covers the terminal: input is off and the page lets go of the keyboard. The
   *  page stays loaded at its size and the `view` stays attached (I20). */
  covered?: boolean
}

/** react-native-webview types the component without `ref`, but its instance has `injectJavaScript`. */
interface PageHandle {
  injectJavaScript(script: string): void
}
const PageWebView = WebView as unknown as ComponentType<WebViewProps & { ref?: Ref<PageHandle> }>

const FALLBACK_SIZE = { cols: 80, rows: 24 }

/** The generated page as a local file: Metro gives a module id, expo-asset a file the WebView can load. */
function usePageUri(): string | null {
  const [uri, setUri] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    const asset = Asset.fromModule(terminalHtml)
    void asset.downloadAsync().then(() => {
      if (live) setUri(asset.localUri ?? asset.uri)
    })
    return () => {
      live = false
    }
  }, [])
  return uri
}

function useAppActive(): boolean {
  const [active, setActive] = useState(AppState.currentState === 'active')
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => setActive(next === 'active'))
    return () => sub.remove()
  }, [])
  return active
}

export function TerminalView({
  terminalId,
  client,
  connected,
  exited,
  restartKey = 0,
  onData,
  onExit,
  onUnavailable,
  onSelection,
  clearSelectionKey = 0,
  covered = false
}: TerminalViewProps): React.JSX.Element | null {
  const colors = useColors()
  const uri = usePageUri()
  const active = useAppActive()
  const page = useRef<PageHandle>(null)
  const [ready, setReady] = useState(false)
  const [size, setSize] = useState<{ cols: number; rows: number } | null>(null)
  const sizeRef = useRef(size)
  useEffect(() => {
    sizeRef.current = size
  }, [size])

  const run = useCallback((command: PageCommand): void => {
    page.current?.injectJavaScript(pageScript(command))
  }, [])

  const sendView = useCallback(
    (id: string | null): void => {
      const { cols, rows } = sizeRef.current ?? FALLBACK_SIZE
      client.send({ type: 'view', terminalId: id, cols, rows })
    },
    [client]
  )

  // Focus: view this terminal (again after a resize, a reconnect or coming back to the foreground).
  const viewing = ready && connected && active && size !== null
  useEffect(() => {
    if (viewing) sendView(terminalId)
  }, [viewing, size?.cols, size?.rows, terminalId, restartKey, sendView])

  // Blur: the app went to the background, or this view goes away.
  useEffect(() => {
    if (!active) sendView(null)
  }, [active, sendView])
  useEffect(() => () => sendView(null), [sendView])

  // Page settings that follow the connection and the theme.
  useEffect(() => {
    if (ready) run({ type: 'enabled', value: connected && !exited && !covered })
  }, [ready, connected, exited, covered, run])
  useEffect(() => {
    if (ready && covered) run({ type: 'blur' })
  }, [ready, covered, run])
  useEffect(() => {
    if (ready) {
      run({
        type: 'colors',
        background: colors.termBg,
        foreground: colors.termFg,
        selection: colors.termSel
      })
    }
  }, [ready, colors.termBg, colors.termFg, colors.termSel, run])

  useEffect(() => {
    if (ready && clearSelectionKey > 0) run({ type: 'clearSelection' })
  }, [ready, clearSelectionKey, run])

  // The frames for the viewed terminal go straight to the page.
  useEffect(() => {
    return client.onFrame((frame: MainFrame) => {
      switch (frame.type) {
        case 'terminal.snapshot':
          if (frame.terminalId === terminalId) run({ type: 'snapshot', data: frame.data })
          break
        case 'terminal.output':
          if (frame.terminalId === terminalId) run({ type: 'write', data: frame.data })
          break
        case 'terminal.exit':
          if (frame.terminalId === terminalId) onExit(frame.exitCode)
          break
        case 'terminal.sizeOwner':
          // The pty takes the phone's size while it views; follow what main says it is.
          if (frame.terminalId === terminalId && frame.owner === 'phone') {
            run({ type: 'resize', cols: frame.cols, rows: frame.rows })
          }
          break
        case 'welcome':
        case 'state.snapshot':
        case 'state.delta':
        case 'rpc.result':
        case 'alert':
        case 'error':
        case 'files.offers':
        case 'tags':
        case 'past.changed':
        case 'chat.changed':
        case 'chat.activity':
          break
      }
    })
  }, [client, terminalId, run, onExit])

  const onMessage = useCallback(
    (event: WebViewMessageEvent): void => {
      const message = parsePageMessage(event.nativeEvent.data)
      if (message === null) return
      if (message.type === 'data') onData(message.data)
      else if (message.type === 'unavailable') onUnavailable()
      else if (message.type === 'selection') onSelection?.(message.text)
      else {
        setSize({ cols: message.cols, rows: message.rows })
        if (message.type === 'ready') setReady(true)
      }
    },
    [onData, onUnavailable, onSelection]
  )

  if (uri === null) return null
  return (
    <PageWebView
      ref={page}
      source={{ uri }}
      originWhitelist={['file://*']}
      onShouldStartLoadWithRequest={(request) => request.url.startsWith('file://')}
      allowFileAccess
      javaScriptEnabled
      domStorageEnabled={false}
      setSupportMultipleWindows={false}
      overScrollMode="never"
      keyboardDisplayRequiresUserAction={false}
      hideKeyboardAccessoryView
      onMessage={onMessage}
      onLoadStart={() => setReady(false)}
      accessibilityLabel={WORDS.terminal}
      style={{ flex: 1, backgroundColor: colors.termBg }}
    />
  )
}
