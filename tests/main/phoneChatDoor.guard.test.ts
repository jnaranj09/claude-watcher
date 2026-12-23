// Invariant I3 of the phone's Chat Send and Stop (spec 2026-12-22 "Invariants", ADR 0006): only the
// phone's `chat.send` and `chat.stop` reach the operator door of the guarded send. Every shipped file
// of `src/main` is scanned for the door's names; the HTTP command list holds neither command.
// LOCKED once approved (`docs/agent/invariants.lock`): a builder never edits this file; changing an
// invariant is the owner's act.
import { resolve } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { apiCommands } from '../../src/main/api/commands'
import { remoteCommands } from '../../src/main/remote/commands'
import { SRC, parseSource, sourceFiles, srcRel } from './sourceScan'

/** Each name of the door, and the only files that may use it. */
const ALLOWED: Record<string, readonly string[]> = {
  phoneChat: [
    'main/api/registry.ts',
    'main/api/testSupport.ts',
    'main/index.ts',
    'main/remote/commands/chatSend.ts',
    'main/remote/commands/chatStop.ts'
  ],
  sendFromPhone: ['main/index.ts', 'main/send/sendWiring.ts'],
  stopFromPhone: ['main/index.ts', 'main/send/sendWiring.ts'],
  createStopTurn: ['main/send/sendWiring.ts', 'main/send/stopTurn.ts'],
  chatSendCommand: ['main/remote/commands/chatSend.ts', 'main/remote/commands/index.ts'],
  chatStopCommand: ['main/remote/commands/chatStop.ts', 'main/remote/commands/index.ts'],
  "'operator'": ['main/send/guardedSend.ts', 'main/send/sendWiring.ts']
}
/** `'operator'` is also a word of memory and goals: there it is no door. */
const DOOR_WORD_DIRS = ['main/send/', 'main/api/', 'main/remote/', 'main/index.ts', 'main/ipc/']

/** The name a node uses: an identifier, or a string (`ctx['phoneChat']`). `'operator'` counts only as
 *  a string, and keeps its quotes. */
function nameOf(node: ts.Node): string | null {
  if (ts.isStringLiteralLike(node)) return node.text === 'operator' ? "'operator'" : node.text
  return ts.isIdentifier(node) ? node.text : null
}

function breaches(file: string, text?: string): string[] {
  const rel = srcRel(file)
  const hits = new Set<string>()
  const visit = (node: ts.Node): void => {
    const name = nameOf(node)
    if (name !== null && Object.hasOwn(ALLOWED, name) && !ALLOWED[name]?.includes(rel)) {
      const scoped = name !== "'operator'" || DOOR_WORD_DIRS.some((d) => rel.startsWith(d))
      if (scoped) hits.add(`${rel} → ${name}`)
    }
    ts.forEachChild(node, visit)
  }
  visit(parseSource(file, text))
  return [...hits].sort()
}

describe("only the phone's commands reach the operator door (I3)", () => {
  it('a probe that uses every name is reported', () => {
    const file = resolve(SRC, 'main/api/commands/probe.ts')
    const text = [
      "import { chatSendCommand } from '../../remote/commands/chatSend'",
      "import { chatStopCommand as stop } from '../../remote/commands/chatStop'",
      "void ctx.phoneChat.send(id, 'x')",
      'void wiring.sendFromPhone(id, text)',
      'void wiring.stopFromPhone(id)',
      'createStopTurn(deps)',
      "core.send(id, text, 'operator')"
    ].join('\n')
    expect(breaches(file, text)).toHaveLength(Object.keys(ALLOWED).length)
  })

  it('a probe that reaches the door by a string is reported', () => {
    const file = resolve(SRC, 'main/api/commands/probe.ts')
    expect(breaches(file, "void ctx['phoneChat'].send(id, 'x')")).toEqual([
      'main/api/commands/probe.ts → phoneChat'
    ])
  })

  it('no other file of src/main uses them', () => {
    const files = sourceFiles().filter((f) => srcRel(f).startsWith('main/'))
    expect(files.length).toBeGreaterThan(100)
    expect(files.flatMap((f) => breaches(f))).toEqual([])
  })

  it('the HTTP list holds neither command; the phone list holds both', () => {
    const phone = ['chat.send', 'chat.stop']
    expect(apiCommands.filter((c) => phone.includes(c.id))).toEqual([])
    expect(remoteCommands.map((c) => c.id).filter((id) => phone.includes(id))).toEqual(phone)
  })
})
