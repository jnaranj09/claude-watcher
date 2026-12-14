// Invariant I13 of phone tags (spec 2026-12-10 "Invariants"): phone and desktop give the same Past
// rows for the same rows, query, filters, tag list and clock, because both call the ONE shared
// `pastView`. A table through `pastView` (a filter on a tag gone from the list included), a
// property that `pastView` is the name search AND the shared filters, and a guard that no file
// under `mobile/src` or `src/renderer` defines its own matcher. LOCKED
// (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is the
// owner's act.
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import ts from 'typescript'
import { filterPastByName } from '../pastSessionView'
import { NO_FILTERS, effectiveFilters, type SessionFilters, type TimePick } from './sessionFilters'
import { filterPastRows, pastView } from './pastFilters'

interface Row {
  id: string
  name: string
  cwd: string
  tagIds: string[]
  launchedAt: number
  endedAt: number
}

/** Local time: the day filters are local calendar days. */
const at = (day: number, hour: number): number => new Date(2026, 11, day, hour).getTime()
const NOW = at(10, 15)
const VISIBLE: ReadonlySet<string> = new Set(['t1', 't2'])

const ROWS: Row[] = [
  {
    id: 'r1',
    name: 'billing api',
    cwd: '/w/api',
    tagIds: ['t1'],
    launchedAt: at(10, 10),
    endedAt: at(10, 12)
  },
  {
    id: 'r2',
    name: 'web app',
    cwd: '/w/web',
    tagIds: ['t2'],
    launchedAt: at(8, 9),
    endedAt: at(8, 18)
  },
  {
    id: 'r3',
    name: 'Billing worker',
    cwd: '/w/api',
    tagIds: [],
    launchedAt: at(5, 9),
    endedAt: at(9, 10)
  },
  {
    id: 'r4',
    name: 'docs',
    cwd: '/w/docs',
    tagIds: ['t1', 't2'],
    launchedAt: at(1, 9),
    endedAt: at(2, 9)
  }
]

const f = (over: Partial<SessionFilters>): SessionFilters => ({ ...NO_FILTERS, ...over })

const TABLE: Array<{ label: string; query: string; filters: SessionFilters; ids: string[] }> = [
  { label: 'query only', query: ' BILLING ', filters: NO_FILTERS, ids: ['r1', 'r3'] },
  { label: 'tag any-of', query: '', filters: f({ tagIds: ['t2'] }), ids: ['r2', 'r4'] },
  {
    label: 'folder any-of',
    query: '',
    filters: f({ folders: ['/w/api', '/w/docs'] }),
    ids: ['r1', 'r3', 'r4']
  },
  {
    label: 'launched today',
    query: '',
    filters: f({ launched: { kind: 'preset', range: 'today' } }),
    ids: ['r1']
  },
  {
    label: 'ended on a day',
    query: '',
    filters: f({ ended: { kind: 'on', day: '2026-12-08' } }),
    ids: ['r2']
  },
  {
    label: 'ended since a day',
    query: '',
    filters: f({ ended: { kind: 'since', day: '2026-12-08' } }),
    ids: ['r1', 'r2', 'r3']
  },
  {
    label: 'tag AND folder',
    query: '',
    filters: f({ tagIds: ['t1'], folders: ['/w/api'] }),
    ids: ['r1']
  },
  {
    label: 'a gone tag id alone is as if absent',
    query: '',
    filters: f({ tagIds: ['gone'] }),
    ids: ['r1', 'r2', 'r3', 'r4']
  },
  {
    label: 'a gone tag id beside a visible one is dropped',
    query: '',
    filters: f({ tagIds: ['gone', 't2'] }),
    ids: ['r2', 'r4']
  },
  { label: 'empty filters', query: '', filters: NO_FILTERS, ids: ['r1', 'r2', 'r3', 'r4'] },
  {
    label: 'query AND filters',
    query: 'billing',
    filters: f({ tagIds: ['t1'] }),
    ids: ['r1']
  }
]

describe('pastView (I13)', () => {
  it.each(TABLE)('$label', ({ query, filters, ids }) => {
    const rows = pastView({ rows: ROWS, query, filters, visibleTagIds: VISIBLE, now: NOW })
    expect(rows.map((r) => r.id)).toEqual(ids)
  })

  const DAYS = ['2026-12-01', '2026-12-08', '2026-12-10']
  const pickArb: fc.Arbitrary<TimePick | null> = fc.oneof(
    fc.constant(null),
    fc.record({
      kind: fc.constant('preset' as const),
      range: fc.constantFrom('today' as const, '7d' as const, '30d' as const)
    }),
    fc.record({ kind: fc.constant('on' as const), day: fc.constantFrom(...DAYS) }),
    fc.record({ kind: fc.constant('since' as const), day: fc.constantFrom(...DAYS) })
  )
  const TAGS = ['t1', 't2', 't3', 'gone']
  const FOLDERS = ['/w/api', '/w/web', '/w/docs']
  const timeArb = fc.integer({ min: at(1, 0), max: NOW })
  const rowArb = fc.record({
    id: fc.uuid(),
    name: fc.constantFrom('billing api', 'web app', 'Billing worker', 'docs'),
    cwd: fc.constantFrom(...FOLDERS),
    tagIds: fc.subarray(['t1', 't2', 't3']),
    launchedAt: timeArb,
    endedAt: timeArb
  })
  const filtersArb = fc.record({
    tagIds: fc.subarray(TAGS),
    folders: fc.subarray(FOLDERS),
    launched: pickArb,
    ended: pickArb
  })

  it('equals the name search AND the shared filters over the visible tags', () => {
    fc.assert(
      fc.property(
        fc.array(rowArb, { maxLength: 12 }),
        filtersArb,
        fc.subarray(TAGS),
        fc.constantFrom('', 'bil', 'WEB', ' docs '),
        (rows, picked, visibleList, query) => {
          const filters = f(picked)
          const visible = new Set(visibleList)
          const byName = new Set(filterPastByName(rows, query))
          const byFilter = new Set(filterPastRows(rows, effectiveFilters(filters, visible), NOW))
          const expected = rows.filter((r) => byName.has(r) && byFilter.has(r))
          expect(pastView({ rows, query, filters, visibleTagIds: visible, now: NOW })).toEqual(
            expected
          )
        }
      )
    )
  })
})

// ── Guard: one matcher (I13) ─────────────────────────────────────────────────────────────────────

const ROOT = resolve(__dirname, '../../..')
const ROOTS = ['mobile/src', 'src/renderer']
const OWN_NAMES = new Set(['matchesFilters', 'filterPastRows', 'pastView'])

/** Non-test TS and TSX files under `dir`: no `*.test.*`, nothing under `test/`, `__fixtures__` or
 *  `node_modules`. `.d.ts` files are read. */
function nonTestFiles(dir: string): string[] {
  const out: string[] = []
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) {
      if (!['test', '__fixtures__', 'node_modules'].includes(e.name)) out.push(...nonTestFiles(p))
    } else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) {
      out.push(p)
    }
  }
  return out
}

/** The TOP-LEVEL function declarations and variable statements in `text` named like the shared
 *  matcher. A local of the same name inside a function (`const pastView = useMemo(…)` in a
 *  component) is a call site, not a second matcher, so it is not read. */
function ownMatchers(file: string, text: string): string[] {
  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind)
  const names = sf.statements.flatMap((st) => {
    if (ts.isFunctionDeclaration(st)) return st.name === undefined ? [] : [st.name]
    if (ts.isVariableStatement(st)) return st.declarationList.declarations.map((d) => d.name)
    return []
  })
  return names.flatMap((n) => (ts.isIdentifier(n) && OWN_NAMES.has(n.text) ? [n.text] : []))
}

describe('one matcher for Past rows (I13 guard)', () => {
  it('reads declarations, not re-exports, comments or strings', () => {
    const probe = [
      'function pastView() { return [] }',
      'export const filterPastRows = () => []',
      "export { matchesFilters } from '../../../shared/filters/sessionFilters'",
      '// function matchesFilters() {}',
      "const label = 'pastView'"
    ].join('\n')
    expect(ownMatchers('probe.ts', probe)).toEqual(['pastView', 'filterPastRows'])
  })

  it('flags a top-level exported function, not a local of the same name inside a function', () => {
    const topLevel = 'export function pastView() { return [] }'
    const local = [
      'export function PastSessionsScreen() {',
      '  const pastView = useMemo(() => [], [])',
      '  return pastView',
      '}'
    ].join('\n')
    expect(ownMatchers('top.tsx', topLevel)).toEqual(['pastView'])
    expect(ownMatchers('local.tsx', local)).toEqual([])
  })

  it.each(ROOTS)('no non-test file under %s declares its own matcher', (root) => {
    const files = nonTestFiles(join(ROOT, root))
    expect(files.length).toBeGreaterThan(0)
    const hits = files.flatMap((file) =>
      ownMatchers(file, readFileSync(file, 'utf8')).map(
        (name) => `${file.slice(ROOT.length + 1)}: ${name}`
      )
    )
    expect(hits).toEqual([])
  })
})
