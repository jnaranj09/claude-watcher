// The compose box (spec 2026-11-27-file-transfer §1 "Compose box rules", mockup D): per terminal,
// the attachments picked for it (uploading, done with the desktop's path, or failed) and the words
// the owner adds. Nothing here reaches the pty: only the box's Send does, as the owner's own act.
// View-state in the phone's memory only: leaving the screen keeps a box, closing the app loses it.
// Uploads run outside any screen (`startUploads`), so leaving the terminal does not stop them; `clear`
// and `remove` abort the ones still running. Once an upload ends its file's cache copy is removed.
import { create } from 'zustand'
import type { UploadResult } from '../connection/files'
import { WORDS } from '../copy'

export type FailCode = Extract<UploadResult, { ok: false }>['code']

export interface ComposeItem {
  id: string
  name: string
  /** The picker's size, null when it did not say. */
  size: number | null
  state: 'uploading' | 'done' | 'failed'
  sent: number
  total: number
  /** The desktop's absolute path, once done. */
  path?: string
  /** Why it failed, once failed. */
  code?: FailCode
}

export interface ComposeBox {
  items: ComposeItem[]
  text: string
}

const EMPTY: ComposeBox = { items: [], text: '' }

interface ComposeStore {
  boxes: Record<string, ComposeBox>
}

export const useComposeStore = create<ComposeStore>(() => ({ boxes: {} }))

/** A terminal's box; the same empty box for one that has none. */
export function boxOf(boxes: Record<string, ComposeBox>, terminalId: string): ComposeBox {
  return boxes[terminalId] ?? EMPTY
}

/** Nothing pending: the box is not drawn. */
export function isEmpty(box: ComposeBox): boolean {
  return box.items.length === 0 && box.text === ''
}

/** Send waits for every upload, and needs at least one done. */
export function canSend(box: ComposeBox): boolean {
  return (
    box.items.some((i) => i.state === 'done') && !box.items.some((i) => i.state === 'uploading')
  )
}

/** A path that holds whitespace in double quotes (macOS userData is `Application Support`). */
function quoted(path: string): string {
  return /\s/.test(path) ? `"${path}"` : path
}

/** The done paths in pick order, one space apart, then a space and the words. */
export function message(box: ComposeBox): string {
  const paths = box.items.flatMap((i) =>
    i.state === 'done' && i.path !== undefined ? [quoted(i.path)] : []
  )
  const text = box.text.trim()
  return [...paths, ...(text === '' ? [] : [text])].join(' ')
}

const MB = 1024 * 1024

/** Bytes as MB: one decimal under 10 MB, whole above (`2.5`, `28`). */
export function mb(bytes: number): string {
  const tenths = Math.round((bytes / MB) * 10) / 10
  return tenths < 10 ? tenths.toFixed(1) : String(Math.round(bytes / MB))
}

/** `12 of 20 MB`: one decimal under 10 MB. */
export function progressText(sent: number, total: number): string {
  return WORDS.uploadProgress(mb(sent), mb(total))
}

/** The one line a failed upload shows. */
export function failureLine(code: FailCode): string {
  switch (code) {
    case 'too_large':
      return WORDS.fileTooLarge
    case 'terminal_not_found':
      return WORDS.sessionNotRunning
    case 'disk_full':
      return WORDS.desktopDiskFull
    case 'name_invalid':
    case 'internal':
    case 'no_answer':
      return WORDS.uploadFailed
  }
}

/** The running uploads' aborts, by item id. */
const running = new Map<string, AbortController>()

function abort(ids: string[]): void {
  for (const id of ids) {
    running.get(id)?.abort()
    running.delete(id)
  }
}

function update(terminalId: string, change: (box: ComposeBox) => ComposeBox): void {
  useComposeStore.setState((s) => ({
    boxes: { ...s.boxes, [terminalId]: change(boxOf(s.boxes, terminalId)) }
  }))
}

function patch(terminalId: string, id: string, fields: Partial<ComposeItem>): void {
  update(terminalId, (box) =>
    box.items.some((i) => i.id === id)
      ? { ...box, items: box.items.map((i) => (i.id === id ? { ...i, ...fields } : i)) }
      : box
  )
}

/** One terminal's box: its current items and words, its changes, and Send's two questions. */
export function composeFor(terminalId: string): ComposeBox & {
  add(item: { id: string; name: string; size: number | null }): void
  progress(id: string, sent: number, total: number): void
  done(id: string, path: string): void
  fail(id: string, code: FailCode): void
  remove(id: string): void
  setText(text: string): void
  clear(): void
  canSend(): boolean
  message(): string
} {
  const box = boxOf(useComposeStore.getState().boxes, terminalId)
  return {
    items: box.items,
    text: box.text,
    add: (item) =>
      update(terminalId, (b) => ({
        ...b,
        items: [...b.items, { ...item, state: 'uploading', sent: 0, total: item.size ?? 0 }]
      })),
    progress: (id, sent, total) => patch(terminalId, id, { sent, total }),
    done: (id, path) => patch(terminalId, id, { state: 'done', path }),
    fail: (id, code) => patch(terminalId, id, { state: 'failed', code }),
    remove: (id) => {
      abort([id])
      update(terminalId, (b) => ({ ...b, items: b.items.filter((i) => i.id !== id) }))
    },
    setText: (text) => update(terminalId, (b) => ({ ...b, text })),
    clear: () => {
      abort(boxOf(useComposeStore.getState().boxes, terminalId).items.map((i) => i.id))
      update(terminalId, () => EMPTY)
    },
    canSend: () => canSend(boxOf(useComposeStore.getState().boxes, terminalId)),
    message: () => message(boxOf(useComposeStore.getState().boxes, terminalId))
  }
}

/** A file a picker handed back. */
export interface PickedFile {
  uri: string
  name: string
  size: number | null
}

type Upload = (
  f: PickedFile,
  terminalId: string,
  onProgress: (sent: number, total: number) => void,
  signal: AbortSignal
) => Promise<UploadResult>

let nextId = 0

/** What removes a file's cache copy once its upload ends; set once by `App.tsx`
 *  (`releasePickedCopy`). Unset (a test that does not set it), a release logs a code. */
let copyReleaser: ((uri: string) => void) | null = null

export function setCopyReleaser(release: ((uri: string) => void) | null): void {
  copyReleaser = release
}

/** Hands one picked or shared file's URI to the copy releaser. Never throws. */
export function releasePicked(uri: string): void {
  if (copyReleaser === null) {
    console.warn('[files] code=cache_release_unset')
    return
  }
  try {
    copyReleaser(uri)
  } catch {
    console.warn('[files] code=cache_delete_failed')
  }
}

/**
 * Adds each file to the terminal's box and uploads it (`upload` is `uploadFile`; tests pass a fake).
 * Resolves when every upload has ended. An item removed or cleared meanwhile stays gone. Each
 * file's cache copy is released once its upload ends (`releasePicked`).
 */
export async function startUploads(
  terminalId: string,
  files: PickedFile[],
  upload: Upload
): Promise<void> {
  const box = composeFor(terminalId)
  await Promise.all(
    files.map(async (f) => {
      nextId += 1
      const id = `f${nextId}`
      const controller = new AbortController()
      running.set(id, controller)
      box.add({ id, name: f.name, size: f.size })
      const result = await upload(
        f,
        terminalId,
        (sent, total) => box.progress(id, sent, total),
        controller.signal
      ).catch((): UploadResult => ({ ok: false, code: 'no_answer' }))
      running.delete(id)
      // The upload has ended (done, failed or cancelled): its cache copy is not needed any more.
      releasePicked(f.uri)
      if (result.ok) box.done(id, result.path)
      else box.fail(id, result.code)
    })
  )
}
