// Invariant I12 of the phone Chat view (spec 2026-12-16 "Invariants"; ADR 0004 decision 1): `marked`
// is imported only in `src/main/chat/chatAdapter/`, and only its lexer is used: the one value any
// file may take from `marked` is `Lexer` (types are erased and free), never the default export, a
// namespace, `marked`, `parse`, `parseInline`, `Parser` or a renderer. The phone app never imports
// it. The pin is exact (`"marked": "18.4.2"`, root `dependencies`). Every TS/TSX file under `src/`
// and `mobile/src/` is parsed (tests included), so a comment never counts and a re-export or a
// dynamic import does.
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import ts from 'typescript'

const ROOT = resolve(__dirname, '../..')
const ADAPTER = 'src/main/chat/chatAdapter/'
const ALLOWED_VALUES: ReadonlySet<string> = new Set(['Lexer'])

interface MarkedUse {
  /** The name taken from `marked` (`default`, `*` for a namespace, a re-export-all or a dynamic
   *  import), and whether it is type-only. */
  name: string
  typeOnly: boolean
}

const isMarked = (spec: string): boolean => spec === 'marked' || spec.startsWith('marked/')

function importUses(clause: ts.ImportClause): MarkedUse[] {
  const typeOnly = clause.isTypeOnly
  const out: MarkedUse[] = []
  if (clause.name !== undefined) out.push({ name: 'default', typeOnly })
  const bindings = clause.namedBindings
  if (bindings !== undefined && ts.isNamespaceImport(bindings)) out.push({ name: '*', typeOnly })
  if (bindings !== undefined && ts.isNamedImports(bindings)) {
    for (const el of bindings.elements) {
      out.push({
        name: (el.propertyName ?? el.name).text,
        typeOnly: typeOnly || el.isTypeOnly
      })
    }
  }
  return out
}

function exportUses(node: ts.ExportDeclaration): MarkedUse[] {
  const clause = node.exportClause
  if (clause === undefined || !ts.isNamedExports(clause)) {
    return [{ name: '*', typeOnly: node.isTypeOnly }]
  }
  return clause.elements.map((el) => ({
    name: (el.propertyName ?? el.name).text,
    typeOnly: node.isTypeOnly || el.isTypeOnly
  }))
}

const markedText = (node: ts.Node | undefined): boolean =>
  node !== undefined && ts.isStringLiteral(node) && isMarked(node.text)

function isMarkedImportCall(node: ts.Node): boolean {
  if (!ts.isCallExpression(node)) return false
  const callee = node.expression
  const loads =
    callee.kind === ts.SyntaxKind.ImportKeyword ||
    (ts.isIdentifier(callee) && callee.text === 'require')
  return loads && markedText(node.arguments[0])
}

/** The uses of `marked` one node makes (not its children). */
function usesOf(node: ts.Node): MarkedUse[] {
  if (ts.isImportDeclaration(node) && markedText(node.moduleSpecifier)) {
    return node.importClause ? importUses(node.importClause) : [{ name: '*', typeOnly: false }]
  }
  if (ts.isExportDeclaration(node) && markedText(node.moduleSpecifier)) return exportUses(node)
  if (isMarkedImportCall(node)) return [{ name: '*', typeOnly: false }]
  if (
    ts.isImportTypeNode(node) &&
    ts.isLiteralTypeNode(node.argument) &&
    markedText(node.argument.literal)
  ) {
    return [{ name: '*', typeOnly: true }]
  }
  return []
}

/** Every use of `marked` in one source text. */
function markedUses(fileName: string, text: string): MarkedUse[] {
  const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true)
  const out: MarkedUse[] = []
  const visit = (node: ts.Node): void => {
    out.push(...usesOf(node))
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return out
}

/** The findings for one file at a repo-relative path. */
function violations(rel: string, text: string): string[] {
  const uses = markedUses(rel, text)
  if (uses.length === 0) return []
  if (!rel.startsWith(ADAPTER)) return [`${rel}: imports marked outside ${ADAPTER}`]
  return uses
    .filter((u) => !u.typeOnly && !ALLOWED_VALUES.has(u.name))
    .map((u) => `${rel}: takes ${u.name} from marked (only Lexer)`)
}

function walk(dir: string): string[] {
  const out: string[] = []
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules') continue
    const p = join(dir, e.name)
    if (e.isDirectory()) out.push(...walk(p))
    else if (/\.(ts|tsx|mts|cts)$/.test(e.name)) out.push(p)
  }
  return out
}

const rel = (p: string): string => relative(ROOT, p).split(sep).join('/')

describe('probes', () => {
  it('allows Lexer and types, inside the adapter folder', () => {
    expect(violations(`${ADAPTER}marked.ts`, "export { Lexer } from 'marked'\n")).toEqual([])
    expect(
      violations(
        `${ADAPTER}blocks.ts`,
        "import { Lexer, type Token } from 'marked'\nimport type { Tokens } from 'marked'\n"
      )
    ).toEqual([])
  })

  it.each([
    ["import { marked } from 'marked'", 'marked'],
    ["import { parse } from 'marked'", 'parse'],
    ["import { parseInline } from 'marked'", 'parseInline'],
    ["import { Parser } from 'marked'", 'Parser'],
    ["import { Renderer } from 'marked'", 'Renderer'],
    ["import { marked as m } from 'marked'", 'marked'],
    ["import m from 'marked'", 'default'],
    ["import * as m from 'marked'", '*'],
    ["export * from 'marked'", '*'],
    ["export { parse } from 'marked'", 'parse'],
    ["void import('marked')", '*'],
    ["const m = require('marked')", '*']
  ])('flags `%s` inside the adapter folder', (source, name) => {
    expect(violations(`${ADAPTER}x.ts`, source)).toEqual([
      `${ADAPTER}x.ts: takes ${name} from marked (only Lexer)`
    ])
  })

  it.each([
    'src/main/chat/chatPage.ts',
    'src/renderer/src/x.tsx',
    'src/shared/remote/chat.ts',
    'mobile/src/chat/x.tsx'
  ])('flags any import of marked in %s', (path) => {
    expect(violations(path, "import { Lexer } from 'marked'")).toEqual([
      `${path}: imports marked outside ${ADAPTER}`
    ])
  })

  it('a comment that names marked is not an import', () => {
    expect(
      violations('src/main/x.ts', "// import { marked } from 'marked'\nconst a = 1\n")
    ).toEqual([])
  })
})

describe('marked guard (I12)', () => {
  const files = [...walk(join(ROOT, 'src')), ...walk(join(ROOT, 'mobile', 'src'))]
  const found = files.map((f) => ({ rel: rel(f), text: readFileSync(f, 'utf8') }))

  it('walks the source (a walk that finds no files is broken)', () => {
    expect(found.length).toBeGreaterThan(500)
    expect(found.some((f) => f.rel.startsWith('mobile/src/'))).toBe(true)
  })

  it('marked is used only in the chat adapter folder, and only its Lexer', () => {
    expect(found.flatMap((f) => violations(f.rel, f.text))).toEqual([])
  }, 30_000)

  it('the adapter does import marked (the guard is not empty)', () => {
    expect(found.filter((f) => markedUses(f.rel, f.text).length > 0).map((f) => f.rel)).toContain(
      `${ADAPTER}marked.ts`
    )
  }, 30_000)

  it('marked is pinned exactly to 18.4.2 in the root dependencies, and the phone has none', () => {
    const root = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>
      devDependencies?: Record<string, string>
    }
    const phone = JSON.parse(readFileSync(join(ROOT, 'mobile', 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>
      devDependencies?: Record<string, string>
    }
    expect(root.dependencies?.marked).toBe('18.4.2')
    expect(root.devDependencies?.marked).toBeUndefined()
    expect(phone.dependencies?.marked).toBeUndefined()
    expect(phone.devDependencies?.marked).toBeUndefined()
  })
})
