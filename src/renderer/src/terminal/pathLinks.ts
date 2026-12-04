// Ctrl+click on a file path in terminal output (spec 2026-11-27 §3). An xterm link provider finds
// path-looking tokens on a line, asks MAIN which of them are existing files (one `check` call per
// line), and underlines only those. MAIN resolves a path against the terminal's own folder and
// opens it; the renderer only hands over the text it saw. URLs stay with the web-links addon.
import type { ILink, ILinkProvider, Terminal } from '@xterm/xterm'
import { REMOTE_TERMS } from '../copy/terms'
import { toast } from '../stores/toastStore'
import { createLinkClickGuard, isOpenGesture } from './terminalLinks'

const LOG_PREFIX = '[claude-watcher][links]'
const MAX_CANDIDATES_PER_LINE = 20

export interface PathCandidate {
  text: string
  start: number
  end: number
}

type OpenAnswer = { ok: true; how: 'opened' | 'shown' } | { ok: false; code: 'file_not_found' }

export interface PathLinkOpts {
  check: (terminalId: string, candidates: string[]) => Promise<number[]>
  open: (terminalId: string, text: string) => Promise<OpenAnswer>
  /** The click guard that takes a gesture click on a hovered path before xterm reports it. */
  guard: { hover(text: string): void; leave(): void }
  toastError: (message: string) => void
  isMac: boolean
}

// A token of path characters with an optional :line[:col] tail. `:` is not a path character, so a
// `scheme://` URL splits into a bare scheme word and a `//host/…` token that is skipped below.
const TOKEN = /[\w.~/@+-]+(?::\d+(?::\d+)?)?/g
// A known extension has at least one letter, so a version (`v1.2`, `1.5`) is not a file.
const EXTENSION = /\.(?=[A-Za-z0-9]*[A-Za-z])[A-Za-z0-9]{1,8}$/

const LINE_TAIL = /:\d+(?::\d+)?$/

/** The token as a path candidate, or null when it is not one (URL rest, version, plain word). */
function candidateText(line: string, start: number, raw: string): string | null {
  const hasSuffix = LINE_TAIL.test(raw)
  // Sentence punctuation ends a token ("see a/b.ts."); a :line tail ends in digits, so skip it.
  const text = hasSuffix ? raw : raw.replace(/[.-]+$/, '')
  if (text.startsWith('//') || line.slice(start - 1, start + 2) === '://') return null
  const base = hasSuffix ? text.replace(LINE_TAIL, '') : text
  if (!/[A-Za-z0-9]/.test(base)) return null
  return base.includes('/') || EXTENSION.test(base) ? text : null
}

export function findPathCandidates(line: string): PathCandidate[] {
  const found: PathCandidate[] = []
  for (const m of line.matchAll(TOKEN)) {
    if (found.length >= MAX_CANDIDATES_PER_LINE) break
    const text = candidateText(line, m.index, m[0])
    if (text !== null) found.push({ text, start: m.index, end: m.index + text.length })
  }
  return found
}

/** Opens the path and turns every failure into a toast; never rejects. Used by the link's own
 *  activate and by the click guard (which takes the gesture click before xterm). */
export function openPathWithFeedback(
  terminalId: string,
  text: string,
  opts: Pick<PathLinkOpts, 'open' | 'toastError'>
): Promise<void> {
  return opts.open(terminalId, text).then(
    (answer) => {
      if (!answer.ok) opts.toastError(REMOTE_TERMS.fileGone)
    },
    () => {
      // Never the path or the error in the log: a path names the operator's files.
      console.warn(`${LOG_PREFIX} code=path_open_failed`)
      opts.toastError(REMOTE_TERMS.fileOpenFailed)
    }
  )
}

export function createPathLinkProvider(
  term: Terminal,
  terminalId: string,
  opts: PathLinkOpts
): ILinkProvider {
  return {
    provideLinks(y, callback) {
      const line = term.buffer.active.getLine(y - 1)?.translateToString(true) ?? ''
      const candidates = findPathCandidates(line)
      if (candidates.length === 0) {
        callback(undefined)
        return
      }
      opts
        .check(
          terminalId,
          candidates.map((c) => c.text)
        )
        .then(
          (existing) => {
            const links: ILink[] = []
            for (const index of existing) {
              const c = candidates[index]
              if (c === undefined) continue
              links.push({
                text: c.text,
                range: { start: { x: c.start + 1, y }, end: { x: c.end, y } },
                decorations: { underline: true, pointerCursor: true },
                activate: (event, text) => {
                  if (!isOpenGesture(event, opts.isMac)) return
                  void openPathWithFeedback(terminalId, text, opts)
                },
                hover: (_event, text) => opts.guard.hover(text),
                leave: () => opts.guard.leave()
              })
            }
            callback(links.length > 0 ? links : undefined)
          },
          () => {
            console.warn(`${LOG_PREFIX} code=path_check_failed`)
            callback(undefined)
          }
        )
    }
  }
}

/** The real seams behind a terminal's path links: main through the preload's `window.links`, read
 *  at call time, and the app's error toast. */
export const windowPathSeams: Pick<PathLinkOpts, 'check' | 'open' | 'toastError'> = {
  check: (id, candidates) => window.links.checkPaths(id, candidates),
  open: (id, text) => window.links.openPath(id, text),
  toastError: (message) => {
    toast.error(message)
  }
}

/** Wires Ctrl+click (Cmd+click on macOS) on file paths into an opened terminal: the link provider,
 *  and its click guard on `container` in the CAPTURE phase, so a gesture click on a hovered path is
 *  taken before xterm sees it. Returns the detach (the provider goes with the terminal). */
export function attachPathLinks(
  term: Terminal,
  container: HTMLElement,
  terminalId: string,
  isMac: boolean,
  seams: Pick<PathLinkOpts, 'check' | 'open' | 'toastError'> = windowPathSeams
): () => void {
  const opts = { ...seams, isMac }
  const guard = createLinkClickGuard({
    open: (text) => openPathWithFeedback(terminalId, text, opts),
    isMac
  })
  term.registerLinkProvider(createPathLinkProvider(term, terminalId, { ...opts, guard }))
  container.addEventListener('mousedown', guard.onMouseDown, true)
  container.addEventListener('mouseup', guard.onMouseUp, true)
  return () => {
    container.removeEventListener('mousedown', guard.onMouseDown, true)
    container.removeEventListener('mouseup', guard.onMouseUp, true)
  }
}
