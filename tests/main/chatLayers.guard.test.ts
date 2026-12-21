// Guard `chat-layers` (spec 2026-12-16 "Main"): the phone Chat view's main code is pure of the
// desktop shell. No file under `src/main/chat/` imports `electron` (the file reader, the lexer and
// the path checks run in node alone), so the same modules work in a plain test and never reach a
// window, an IPC channel or `shell`. The walk fails when it finds no files, so a moved folder
// cannot turn the guard into a pass over nothing.
import { describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { SRC, importSpecifiers, parseSource, sourceFiles, srcRel } from './sourceScan'

const CHAT_DIR = `${join(SRC, 'main', 'chat')}/`

const electronImports = (file: string, text?: string): string[] =>
  importSpecifiers(parseSource(file, text))
    .filter((s) => s === 'electron' || s.startsWith('electron/'))
    .map((s) => `${srcRel(file)} → ${s}`)

describe('chat layers', () => {
  const files = sourceFiles().filter((f) => f.startsWith(CHAT_DIR))

  it('finds the chat sources (the walk is not blind)', () => {
    expect(files.length).toBeGreaterThan(5)
    expect(files.map(srcRel)).toContain('main/chat/createChat.ts')
  })

  it('no file under src/main/chat/ imports electron', () => {
    expect(files.flatMap((f) => electronImports(f))).toEqual([])
  })

  it('the check itself flags an electron import, value or type, and a dynamic one', () => {
    const f = join(SRC, 'main', 'chat', 'x.ts')
    expect(
      electronImports(
        f,
        "import { app } from 'electron'\nimport type { Shell } from 'electron/main'\nvoid import('electron')\n"
      )
    ).toEqual([
      'main/chat/x.ts → electron',
      'main/chat/x.ts → electron/main',
      'main/chat/x.ts → electron'
    ])
  })
})
