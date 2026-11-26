// The one source scanner behind the structural guards in tests/main (layers, silent catches, type
// assertions). It reads `src/` the way the compiler does — through the TypeScript AST — so a
// comment or a string that merely LOOKS like an import, a catch or a cast is never counted.
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import ts from 'typescript'

export const SRC = resolve(__dirname, '../../src')

/** Path relative to `src/`, always with `/` (stable keys for allow-lists and messages). */
export const srcRel = (file: string): string => relative(SRC, file).split(sep).join('/')

/** Every shipped source file under `src/`: no tests, no fixtures. `.d.ts` only when asked. */
export function sourceFiles(options: { declarations?: boolean } = {}): string[] {
  const out: string[] = []
  const walk = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name)
      if (e.isDirectory()) {
        if (e.name !== '__fixtures__' && e.name !== 'test') walk(p)
      } else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) {
        if (options.declarations === true || !e.name.endsWith('.d.ts')) out.push(p)
      }
    }
  }
  walk(SRC)
  return out.sort()
}

export function parseSource(file: string, text = readFileSync(file, 'utf8')): ts.SourceFile {
  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind)
}

// ── Layers (technical-taste §5b-16) ─────────────────────────────────────────────────────────────

/** Module specifiers of every import, re-export, `import type`, `import('x')` type and dynamic
 *  `import('x')` in the file. */
export function importSpecifiers(sf: ts.SourceFile): string[] {
  const out: string[] = []
  const visit = (node: ts.Node): void => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier !== undefined &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      out.push(node.moduleSpecifier.text)
    } else if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal)
    ) {
      out.push(node.argument.literal.text)
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] !== undefined &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      out.push(node.arguments[0].text)
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return out
}

const BANNED_LAYERS: Record<string, { layers: readonly string[]; packages: readonly string[] }> = {
  shared: { layers: ['main', 'preload', 'renderer', 'mod'], packages: ['electron', 'node-pty'] },
  renderer: { layers: ['main', 'preload', 'mod'], packages: ['electron', 'node-pty'] },
  preload: { layers: ['main', 'renderer', 'mod'], packages: ['node-pty'] },
  main: { layers: ['preload', 'renderer', 'mod'], packages: [] }
}

/** The bridge mod runs inside claude's engine (no DOM, no Node): a file under `mod/<name>/`
 *  imports only its own folder and the engine's `claude-code` module. */
function modViolations(from: string, file: string, specifiers: readonly string[]): string[] {
  const own = from.split('/').slice(0, 2).join('/')
  const hits: string[] = []
  for (const spec of specifiers) {
    if (spec.startsWith('.')) {
      const target = srcRel(resolve(dirname(file), spec))
      if (!target.startsWith(`${own}/`)) hits.push(`${from} → ${target}`)
    } else if (spec !== 'claude-code') {
      hits.push(`${from} → ${spec}`)
    }
  }
  return hits
}

/** The layers and packages a file under `src/<from>` may not import. The remote server takes
 *  everything it needs as injected values (spec 2026-11-25 §5): no `electron` import, not even a
 *  type, under `src/main/remote/`. */
function bannedFor(
  from: string
): { layers: readonly string[]; packages: readonly string[] } | undefined {
  if (from.startsWith('main/remote/')) {
    return { layers: BANNED_LAYERS['main']?.layers ?? [], packages: ['electron'] }
  }
  return BANNED_LAYERS[from.split('/')[0] ?? '']
}

/** `<file> → <target>` for each specifier that crosses a banned layer line. */
export function layerViolations(file: string, specifiers: readonly string[]): string[] {
  const from = srcRel(file)
  if (from.startsWith('mod/')) return modViolations(from, file, specifiers)
  const banned = bannedFor(from)
  if (banned === undefined) return []
  const hits: string[] = []
  for (const spec of specifiers) {
    if (spec.startsWith('.')) {
      const target = srcRel(resolve(dirname(file), spec))
      if (banned.layers.includes(target.split('/')[0] ?? '')) hits.push(`${from} → ${target}`)
    } else if (banned.packages.some((p) => spec === p || spec.startsWith(`${p}/`))) {
      hits.push(`${from} → ${spec}`)
    }
  }
  return hits
}

/** `src/shared/` is imported by the phone app too (spec 2026-11-25 §9): a bare import there is
 *  `zod`, or `@xterm/xterm` as a TYPE only. Anything else (a Node module, `electron`, `ws`) would
 *  not load on the phone. Relative imports are the layer rule's business. */
export function sharedPackageViolations(file: string, sf: ts.SourceFile): string[] {
  const from = srcRel(file)
  if (!from.startsWith('shared/')) return []
  const hits: string[] = []
  for (const { spec, typeOnly } of importSites(sf)) {
    if (spec.startsWith('.') || spec === 'zod') continue
    if (spec !== '@xterm/xterm') hits.push(`${from} → ${spec}`)
    else if (!typeOnly) hits.push(`${from} → ${spec} (value import)`)
  }
  return hits
}

interface ImportSite {
  spec: string
  /** `import type`, `export type … from` or an `import('x')` type: erased at build, never loaded. */
  typeOnly: boolean
}

const siteOf = (literal: ts.Node | undefined, typeOnly: boolean): ImportSite | null =>
  literal !== undefined && ts.isStringLiteral(literal) ? { spec: literal.text, typeOnly } : null

/** The import, re-export, `import('x')` type or dynamic import a node is, or null. */
function importSiteOf(node: ts.Node): ImportSite | null {
  if (ts.isImportDeclaration(node)) {
    return siteOf(node.moduleSpecifier, node.importClause?.isTypeOnly === true)
  }
  if (ts.isExportDeclaration(node)) return siteOf(node.moduleSpecifier, node.isTypeOnly)
  if (ts.isImportTypeNode(node)) {
    return ts.isLiteralTypeNode(node.argument) ? siteOf(node.argument.literal, true) : null
  }
  if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
    return siteOf(node.arguments[0], false)
  }
  return null
}

function importSites(sf: ts.SourceFile): ImportSite[] {
  const out: ImportSite[] = []
  const visit = (node: ts.Node): void => {
    const site = importSiteOf(node)
    if (site !== null) out.push(site)
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return out
}

// ── Silent catches (technical-taste §5b-17) ─────────────────────────────────────────────────────

/** Catch blocks with no statement: `empty` (nothing at all), `commented` (only a comment) and,
 *  of those, `unexplained` (the comment is under 3 words — `/* ignore *\/` says no why). */
export function silentCatches(sf: ts.SourceFile): {
  empty: number
  commented: number
  unexplained: number
} {
  const text = sf.getFullText()
  const r = { empty: 0, commented: 0, unexplained: 0 }
  const visit = (node: ts.Node): void => {
    if (ts.isCatchClause(node) && node.block.statements.length === 0) {
      const inner = text.slice(node.block.getStart(sf) + 1, node.block.getEnd() - 1)
      const words = inner
        .replace(/\/\*|\*\/|\/\//g, ' ')
        .split(/\s+/)
        .filter((w) => /\w/.test(w))
      if (words.length === 0) r.empty++
      else {
        r.commented++
        if (words.length < 3) r.unexplained++
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return r
}

// ── Type assertions (technical-taste §5b-9) ─────────────────────────────────────────────────────

/** `x as T`, `<T>x` and `x!` in the file — each tells the compiler to trust us. `as const` is a
 *  literal-type hint, not an assertion. */
export function assertionCount(sf: ts.SourceFile): number {
  let n = 0
  const visit = (node: ts.Node): void => {
    if (ts.isAsExpression(node)) {
      const constHint =
        ts.isTypeReferenceNode(node.type) && node.type.typeName.getText(sf) === 'const'
      if (!constHint) n++
    } else if (ts.isTypeAssertionExpression(node) || ts.isNonNullExpression(node)) {
      n++
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return n
}

// ── Electron imports (technical-taste §5b-22) ───────────────────────────────────────────────────

/** Value bindings imported from 'electron' by their EXPORTED name (an alias does not hide
 *  `ipcMain as m`), plus how many imports take the whole module (namespace, default,
 *  `require('electron')`), which would expose every export as a property. Type-only imports are
 *  skipped. */
export function electronImports(sf: ts.SourceFile): { named: string[]; whole: number } {
  const named: string[] = []
  let whole = 0
  const visit = (node: ts.Node): void => {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text === 'electron' &&
      node.importClause !== undefined &&
      !node.importClause.isTypeOnly
    ) {
      const clause = node.importClause
      if (clause.name !== undefined) whole++
      const bindings = clause.namedBindings
      if (bindings !== undefined && ts.isNamespaceImport(bindings)) whole++
      if (bindings !== undefined && ts.isNamedImports(bindings)) {
        for (const el of bindings.elements) {
          if (!el.isTypeOnly) named.push((el.propertyName ?? el.name).text)
        }
      }
    } else if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'require' &&
      node.arguments[0] !== undefined &&
      ts.isStringLiteral(node.arguments[0]) &&
      node.arguments[0].text === 'electron'
    ) {
      whole++
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return { named, whole }
}
