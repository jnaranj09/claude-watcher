// Invariant I16 of phone tags (spec 2026-12-10 "Invariants", maintainability rule 4): every tag-set
// write in main goes through `src/main/tags/tagToggle.ts`. With the TypeScript checker, this finds
// every call under `src/main` (non-test files) whose callee resolves to `LaunchBoardSeam.setTagsLaunched`,
// `Reducer.setTags` or `PastSessionsStore.setTags`, whatever the receiver is named, and fails on
// any outside `tagToggle.ts` but the in-main whole-set writers allow-listed below. Two in-memory
// probe files prove the check sees `hub.reducer.setTags(…)` and `store.setTags(…)`. LOCKED
// (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is the
// owner's act.
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import ts from 'typescript'
import { SRC, sourceFiles, srcRel } from './sourceScan'

const HELPER = 'main/tags/tagToggle.ts'
const ENGINE = 'main/hub/sessionEngine.ts'

/** In `sessionEngine.ts`, by the enclosing property or function name. */
const ALLOWED: Record<string, string> = {
  setTags: 'the rules engine option: an in-main whole-set writer, one synchronous step',
  pruneTags: 'catalog pruning: an in-main whole-set writer, one synchronous step',
  setTagsLaunched: "the seam's own body, and the dispose delegation of the board to it"
}

/** The raw writers: interface, file and member. */
const TARGETS = [
  { file: 'main/hub/sessionEngine.ts', iface: 'LaunchBoardSeam', member: 'setTagsLaunched' },
  { file: 'main/c9watch/reducer.ts', iface: 'Reducer', member: 'setTags' },
  { file: 'main/persistence/pastSessions.ts', iface: 'PastSessionsStore', member: 'setTags' }
]

const PROBE_DIR = join(SRC, 'main/__tagToggleGuardProbe__')
const PROBES: Record<string, string> = {
  [join(PROBE_DIR, 'reducerProbe.ts')]: [
    "import type { Reducer } from '../c9watch/reducer'",
    'export function reducerProbe(hub: { reducer: Reducer }): void {',
    "  hub.reducer.setTags('s1', [])",
    '}'
  ].join('\n'),
  [join(PROBE_DIR, 'storeProbe.ts')]: [
    "import type { PastSessionsStore } from '../persistence/pastSessions'",
    'export function storeProbe(store: PastSessionsStore): void {',
    "  store.setTags('p1', [])",
    '}'
  ].join('\n')
}

interface Hit {
  file: string
  line: number
  callee: string
  enclosing: string
}

/** The nearest enclosing property, method, function or variable name. */
function enclosingName(node: ts.Node): string {
  for (let p: ts.Node | undefined = node.parent; p !== undefined; p = p.parent) {
    if (
      (ts.isPropertyAssignment(p) ||
        ts.isMethodDeclaration(p) ||
        ts.isFunctionDeclaration(p) ||
        ts.isVariableDeclaration(p)) &&
      p.name !== undefined &&
      ts.isIdentifier(p.name)
    ) {
      return p.name.text
    }
  }
  return '(top level)'
}

/** The member declarations of the raw writers in `program`. */
function targetDeclarations(program: ts.Program): Set<ts.Node> {
  const out = new Set<ts.Node>()
  for (const t of TARGETS) {
    const sf = program.getSourceFile(join(SRC, t.file))
    sf?.forEachChild((node) => {
      if (!ts.isInterfaceDeclaration(node) || node.name.text !== t.iface) return
      for (const m of node.members) {
        if (m.name !== undefined && ts.isIdentifier(m.name) && m.name.text === t.member) out.add(m)
      }
    })
  }
  return out
}

/** Every call in `sf` whose callee resolves to a raw writer. */
function rawWriterCalls(sf: ts.SourceFile, checker: ts.TypeChecker, targets: Set<ts.Node>): Hit[] {
  const hits: Hit[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const declarations = [
        checker.getResolvedSignature(node)?.declaration,
        ...(checker.getSymbolAtLocation(node.expression.name)?.declarations ?? [])
      ]
      if (declarations.some((d) => d !== undefined && targets.has(d))) {
        hits.push({
          file: srcRel(sf.fileName),
          line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
          callee: node.expression.getText(sf),
          enclosing: enclosingName(node)
        })
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return hits
}

const allowed = (hit: Hit): boolean =>
  hit.file === HELPER || (hit.file === ENGINE && hit.enclosing in ALLOWED)

const show = (hit: Hit): string => `${hit.file}:${hit.line} ${hit.callee}(…) in ${hit.enclosing}`

let mainFiles: string[] = []
let hits: Hit[] = []
let targetCount = 0

beforeAll(() => {
  mainFiles = sourceFiles().filter((f) => srcRel(f).startsWith('main/'))
  const host = ts.createCompilerHost({})
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    skipLibCheck: true,
    noEmit: true,
    resolveJsonModule: true,
    esModuleInterop: true,
    types: ['node']
  }
  const probeHost: ts.CompilerHost = {
    ...host,
    fileExists: (f) => f in PROBES || host.fileExists(f),
    readFile: (f) => PROBES[f] ?? host.readFile(f),
    getSourceFile: (f, lang, onError) => {
      const text = PROBES[f]
      return text === undefined
        ? host.getSourceFile(f, lang, onError)
        : ts.createSourceFile(f, text, lang, true)
    }
  }
  const program = ts.createProgram([...mainFiles, ...Object.keys(PROBES)], options, probeHost)
  const checker = program.getTypeChecker()
  const targets = targetDeclarations(program)
  targetCount = targets.size
  hits = [...mainFiles, ...Object.keys(PROBES)].flatMap((f) => {
    const sf = program.getSourceFile(f)
    return sf === undefined ? [] : rawWriterCalls(sf, checker, targets)
  })
}, 180_000)

describe('tag-set writes go through tagToggle.ts (I16)', () => {
  it('the walk finds main files and all three raw writers', () => {
    expect(mainFiles.length).toBeGreaterThan(0)
    expect(targetCount).toBe(TARGETS.length)
  })

  it.each([
    ['hub.reducer.setTags(…)', 'main/__tagToggleGuardProbe__/reducerProbe.ts'],
    ['store.setTags(…) on a PastSessionsStore', 'main/__tagToggleGuardProbe__/storeProbe.ts']
  ])('a probe calling %s is reported', (_label, file) => {
    expect(hits.filter((h) => h.file === file && !allowed(h))).toHaveLength(1)
  })

  it('no raw writer call under src/main outside tagToggle.ts and the allow-list', () => {
    const real = hits.filter((h) => !h.file.startsWith('main/__tagToggleGuardProbe__/'))
    expect(real.filter((h) => !allowed(h)).map(show)).toEqual([])
  })

  it('every allow-list entry still names a call (a stale entry fails)', () => {
    const seen = new Set(hits.filter((h) => h.file === ENGINE).map((h) => h.enclosing))
    expect(Object.keys(ALLOWED).filter((name) => !seen.has(name))).toEqual([])
  })
})
