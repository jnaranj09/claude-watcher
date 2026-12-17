// Invariant I5 of the phone Chat view (spec 2026-12-16 "Invariants", "Phone" merge rules; model
// ChatSync2 `Contiguous`, D10, D14, D27): the newest-page merge result is a contiguous,
// duplicate-free slice of the newest leaf's ancestor path. Held and page are both taken as slices of
// ONE generated tree (the oracle is the tree, not the rule): held is a run of some older leaf's
// path, the page a suffix of the newest leaf's path (a newest page always ends at the leaf).
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import type { ChatItem } from '@shared/remote/chat'
import { mergeNewest, type Held } from './merge'

const S1 = '0f170000-0000-4000-8000-0000000000a1'
const S2 = '0f170000-0000-4000-8000-0000000000a2'

const uuid = (n: number): string => `0f170000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`
const itemOf = (node: number): ChatItem => ({
  kind: 'prompt',
  id: `${(node + 1) * 100}:${uuid(node + 1)}`,
  text: `node ${node}`,
  cut: false
})

/** Node i hangs under `parents[i] % i`; node 0 is the root. The path from the root to `leaf`. */
function pathTo(parents: readonly number[], leaf: number): number[] {
  const path: number[] = []
  for (let at: number | null = leaf; at !== null; at = at === 0 ? null : (parents[at] ?? 0) % at) {
    path.unshift(at)
  }
  return path
}

const caseArb = fc.integer({ min: 1, max: 30 }).chain((n) =>
  fc.record({
    parents: fc.array(fc.nat(), { minLength: n, maxLength: n }),
    heldLeaf: fc.nat({ max: n - 1 }),
    newLeaf: fc.nat({ max: n - 1 }),
    heldFrom: fc.nat(),
    heldLen: fc.nat(),
    pageLen: fc.integer({ min: 1, max: 30 }),
    sameSession: fc.boolean(),
    heldEarlier: fc.option(fc.constant('v1.held.100.x'), { nil: null }),
    heldGap: fc.boolean(),
    pageEarlier: fc.option(fc.constant('v1.page.200.y'), { nil: null }),
    pageGap: fc.boolean()
  })
)

describe('I5: the newest-page merge is a contiguous, duplicate-free slice of the newest path', () => {
  it('for any held run and any newest page cut from one tree', () => {
    fc.assert(
      fc.property(caseArb, (c) => {
        const heldPath = pathTo(c.parents, c.heldLeaf)
        const newPath = pathTo(c.parents, c.newLeaf)
        const from = c.heldFrom % heldPath.length
        const held: Held = {
          sessionId: S1,
          items: heldPath
            .slice(from, from + (c.heldLen % (heldPath.length - from + 1)))
            .map(itemOf),
          earlier: c.heldEarlier,
          gap: c.heldGap
        }
        const pageItems = newPath.slice(Math.max(0, newPath.length - c.pageLen)).map(itemOf)
        const merged = mergeNewest(held, {
          sessionId: c.sameSession ? S1 : S2,
          items: pageItems,
          earlier: c.pageEarlier,
          gap: c.pageGap
        })
        const got = merged.items.map((i: ChatItem) => i.id)
        const path = newPath.map((n) => itemOf(n).id)
        expect(new Set(got).size).toBe(got.length)
        const start = path.indexOf(got[0] ?? '')
        expect(start).toBeGreaterThanOrEqual(0)
        expect(got).toEqual(path.slice(start, start + got.length))
        // The page is always all there, at the end (it is the newest).
        expect(got.slice(got.length - pageItems.length)).toEqual(pageItems.map((i) => i.id))
        expect(merged.sessionId).toBe(c.sameSession ? S1 : S2)
      }),
      { numRuns: 1000 }
    )
  })
})
