// The two file-path channels (spec 2026-11-27 §3). Its own file with no `electron` import, so its
// test needs no Electron mock; `deps` (built in `index.ts`) carries `shell` and the fs checks.
// Arguments are untrusted: parsed here, a bad one throws (zod-boundaries.md).
import { CH } from '../../shared/ipc/contract'
import { PathCheckSchema, PathOpenSchema } from '../../shared/schemas/filePath'
import { existingFiles, openFilePath, type FileOpenDeps } from '../links/filePaths'
import type { TrustedIpc } from './trustedIpc'

export function registerFilePathIpc(ipc: TrustedIpc, deps: FileOpenDeps): void {
  ipc.handle(CH.pathCheck, (_evt, raw: unknown) => {
    const arg = PathCheckSchema.parse(raw)
    return existingFiles(deps, arg.terminalId, arg.candidates)
  })
  ipc.handle(CH.pathOpen, (_evt, raw: unknown) => {
    const arg = PathOpenSchema.parse(raw)
    return openFilePath(deps, arg.terminalId, arg.text)
  })
}
