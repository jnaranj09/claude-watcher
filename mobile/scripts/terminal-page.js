// The script of `assets/terminal.html`, bundled by build-terminal-html.mjs. Foundation stub: it only
// exposes xterm.js. The page's message handling (the WebView bridge, step 8c) replaces it.
import { Terminal } from '@xterm/xterm'

window.createTerminal = (element, options) => {
  const terminal = new Terminal(options)
  terminal.open(element)
  return terminal
}
