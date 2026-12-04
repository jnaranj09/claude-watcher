// Bundles xterm.js (`@xterm/xterm`, the desktop's exact version) and its CSS into ONE self-contained
// page, `assets/terminal.html`, shown in a WebView (spec §9). Run by `npm run build:terminal`;
// the output is generated and not tracked.
import { build } from 'esbuild'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')

// Everything is inline, so the CSP allows nothing from the network.
const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'"

export async function buildTerminalHtml() {
  const bundle = await build({
    entryPoints: [resolve(here, 'terminal-page.js')],
    bundle: true,
    write: false,
    format: 'iife',
    target: 'es2019', // the system WebView of an older phone
    minify: true,
    legalComments: 'none',
    absWorkingDir: root
  })
  const script = bundle.outputFiles[0].text.replaceAll('</script', '<\\/script')
  const css = await readFile(resolve(root, 'node_modules/@xterm/xterm/css/xterm.css'), 'utf8')
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<style>${css}
html, body { margin: 0; height: 100%; background: transparent; overflow: hidden; }
</style>
</head>
<body>
<div id="terminal"></div>
<script>${script}</script>
</body>
</html>
`
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = resolve(root, 'assets/terminal.html')
  await mkdir(dirname(out), { recursive: true })
  await writeFile(out, await buildTerminalHtml())
  console.log(`wrote ${out}`)
}
