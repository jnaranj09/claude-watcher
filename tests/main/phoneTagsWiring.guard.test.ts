// Phone tags (spec 2026-12-10, I14 and the tag write) are wired in `src/main/index.ts`, which no unit
// test imports: without this guard, deleting the desktop's Past push, the remote server's `tags` /
// `pastSessions` deps, or the phone's tag write binding leaves every unit test green. It parses the
// file and matches nodes, so a comment or a string never satisfies it.
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import ts from 'typescript'
import { SRC, parseSource } from './sourceScan'

const ENTRY = join(SRC, 'main/index.ts')

/** Every node under `root`, depth first. */
function nodesOf(root: ts.Node): ts.Node[] {
  const out: ts.Node[] = []
  const visit = (n: ts.Node): void => {
    out.push(n)
    ts.forEachChild(n, visit)
  }
  visit(root)
  return out
}

function isIdentifierNamed(n: ts.Node | undefined, name: string): boolean {
  return n !== undefined && ts.isIdentifier(n) && n.text === name
}

/** Calls of the plain function `name` (callee is that identifier). */
function callsOf(sf: ts.SourceFile, name: string): ts.CallExpression[] {
  return nodesOf(sf).filter(
    (n): n is ts.CallExpression => ts.isCallExpression(n) && isIdentifierNamed(n.expression, name)
  )
}

/** `wirePastSessionsChanged(pastSessionsStore, pushPastSessionsChanged)` as its own statement. */
function wiresPastPush(sf: ts.SourceFile): boolean {
  return callsOf(sf, 'wirePastSessionsChanged').some(
    (c) =>
      ts.isExpressionStatement(c.parent) &&
      isIdentifierNamed(c.arguments[0], 'pastSessionsStore') &&
      isIdentifierNamed(c.arguments[1], 'pushPastSessionsChanged')
  )
}

/** A `key: value` property (value an identifier) anywhere inside the first argument of a
 *  `wireRemote(…)` call. */
function wireRemotePasses(sf: ts.SourceFile, key: string, value: string): boolean {
  return callsOf(sf, 'wireRemote').some((c) => {
    const arg = c.arguments[0]
    if (arg === undefined) return false
    return nodesOf(arg).some(
      (n) =>
        ts.isPropertyAssignment(n) &&
        isIdentifierNamed(n.name, key) &&
        isIdentifierNamed(n.initializer, value)
    )
  })
}

/** A `tagToggle: buildTagToggle(…)` property. */
function bindsTagToggle(sf: ts.SourceFile): boolean {
  return nodesOf(sf).some(
    (n) =>
      ts.isPropertyAssignment(n) &&
      isIdentifierNamed(n.name, 'tagToggle') &&
      ts.isCallExpression(n.initializer) &&
      isIdentifierNamed(n.initializer.expression, 'buildTagToggle')
  )
}

describe('phone tags are wired in index.ts', () => {
  const sf = parseSource(ENTRY)

  it('the desktop Past page follows store changes: wirePastSessionsChanged(pastSessionsStore, pushPastSessionsChanged)', () => {
    expect(wiresPastPush(sf)).toBe(true)
  })

  it.each([
    ['tags', 'tagsStore'],
    ['pastSessions', 'pastSessionsStore']
  ])('the remote server gets %s: %s, so each socket pushes it', (key, value) => {
    expect(wireRemotePasses(sf, key, value)).toBe(true)
  })

  it("the phone's tag write is bound through buildTagToggle", () => {
    expect(bindsTagToggle(sf)).toBe(true)
  })
})

describe('the wiring checks count only real code', () => {
  const probe = (text: string): ts.SourceFile => parseSource(join(SRC, 'main/probe.ts'), text)

  it.each([
    ['in a comment', '// wirePastSessionsChanged(pastSessionsStore, pushPastSessionsChanged)\n'],
    [
      'in a string',
      "const s = 'wirePastSessionsChanged(pastSessionsStore, pushPastSessionsChanged)'\n"
    ],
    ['with the wrong store', 'wirePastSessionsChanged(tagsStore, pushPastSessionsChanged)\n']
  ])('a Past push call %s is not counted', (_label, text) => {
    expect(wiresPastPush(probe(text))).toBe(false)
  })

  it.each([
    ['in a comment', 'wireRemote({ dir })\n// tags: tagsStore\n'],
    ['outside wireRemote', 'const x = { tags: tagsStore }\nwireRemote({ dir })\n']
  ])('a tags key %s is not counted', (_label, text) => {
    expect(wireRemotePasses(probe(text), 'tags', 'tagsStore')).toBe(false)
  })

  it('a tags key in a spread inside wireRemote is counted', () => {
    const text = 'wireRemote({ ...(tagsStore === null ? {} : { tags: tagsStore }) })\n'
    expect(wireRemotePasses(probe(text), 'tags', 'tagsStore')).toBe(true)
  })

  it('a tagToggle bound to an inline object is not counted', () => {
    const text = 'const c = { tagToggle: { live: () => null, past: () => null } }\n'
    expect(bindsTagToggle(probe(text))).toBe(false)
  })
})
