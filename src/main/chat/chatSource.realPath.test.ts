// T-P15's real-path check, one case per clause (`chatSource.ts` `insideProjects`; spec 2026-12-16
// "Main", ADR 0003): a session's `.jsonl` found in the projects folder must resolve, links
// followed, to exactly `<real projects>/<one folder>/<sessionId>.jsonl`. Each case below is caught
// by one clause alone, so removing any single clause turns its case red: another session's file
// (the file name), a deeper path whose second part is `<id>.jsonl` (the part count), the config
// folder above `projects/` (`..`), and a file outside the config folder (the relative path).
// Every refusal answers `transcript_missing` and logs `code=chat_path_refused`, never a path.
// `chatLogLine` names a session id only when it is a UUID. Real files in a temp folder (symlinks
// are the point), the real `locateTranscript`.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileStateOnDisk, locateTranscript } from '../pty/claudeTranscript'
import { chatLogLine, createChatSource } from './chatSource'
import { nextUuid } from './test/transcriptBuilder'

let root: string
let config: string
let projects: string
let logs: string[]

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'chat-realpath-'))
  config = join(root, 'config')
  projects = join(config, 'projects')
  mkdirSync(join(projects, '-work-project'), { recursive: true })
  logs = []
})
afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

function source(id: string): ReturnType<typeof createChatSource> {
  return createChatSource({
    projectsDir: projects,
    realpath: realpathSync,
    locate: (sid) =>
      locateTranscript(
        { projectsDir: projects, listDir: readdirSync, fileState: fileStateOnDisk },
        sid
      ),
    hub: { sessionIdForTerminal: (t) => (t === 't1' ? id : null), transcriptGrown: () => true },
    past: { has: (x) => x === id },
    log: (line) => void logs.push(line)
  })
}

/** Where the link in the project folder points, for session `id`; makes the folders it needs. */
const TARGETS: [string, (id: string) => string][] = [
  [
    "another session's .jsonl in another project folder",
    () => {
      mkdirSync(join(projects, 'b'))
      return join(projects, 'b', `${nextUuid()}.jsonl`)
    }
  ],
  [
    'a deeper path, projects/<a>/<id>.jsonl/<id>.jsonl',
    (id) => {
      mkdirSync(join(projects, 'a', `${id}.jsonl`), { recursive: true })
      return join(projects, 'a', `${id}.jsonl`, `${id}.jsonl`)
    }
  ],
  ['the config folder above projects, ../<id>.jsonl', (id) => join(config, `${id}.jsonl`)],
  ['a file outside the config folder', (id) => join(root, `${id}.jsonl`)]
]

describe('T-P15: the real path is exactly <projects>/<one folder>/<id>.jsonl', () => {
  it.each(TARGETS)(
    'a link to %s → transcript_missing, code=chat_path_refused, no path logged',
    (_n, targetOf) => {
      const id = nextUuid()
      const target = targetOf(id)
      writeFileSync(target, '{}\n')
      symlinkSync(target, join(projects, '-work-project', `${id}.jsonl`))
      const src = source(id)
      const missing = { ok: false, status: 409, code: 'transcript_missing' }
      expect(src.resolve({ kind: 'live', terminalId: 't1' })).toEqual(missing)
      expect(src.resolve({ kind: 'past', id })).toEqual(missing)
      expect(logs).toEqual([
        `[claude-watcher][chat] code=chat_path_refused session=${id}`,
        `[claude-watcher][chat] code=chat_path_refused session=${id}`
      ])
      expect(logs.join('\n')).not.toContain(root)
    }
  )

  it('a link to the same session file in another project folder resolves', () => {
    const id = nextUuid()
    mkdirSync(join(projects, 'b'))
    const target = join(projects, 'b', `${id}.jsonl`)
    writeFileSync(target, '{}\n')
    symlinkSync(target, join(projects, '-work-project', `${id}.jsonl`))
    expect(source(id).resolve({ kind: 'past', id })).toEqual({
      ok: true,
      sessionId: id,
      path: realpathSync(target)
    })
  })
})

describe('chatLogLine: a session id is logged only when it is a UUID', () => {
  it('a forged id is left out of the line; a UUID is kept', () => {
    const id = nextUuid()
    expect(chatLogLine('chat_path_refused', '../../etc/passwd')).toBe(
      '[claude-watcher][chat] code=chat_path_refused'
    )
    expect(chatLogLine('chat_path_refused', id)).toBe(
      `[claude-watcher][chat] code=chat_path_refused session=${id}`
    )
  })
})
