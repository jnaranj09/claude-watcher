// Invariants I1 and I2 of phone tags (spec 2026-12-10 "Invariants", ADR 0001): one tag write
// changes only the tag it names; the same op twice equals once, and a no-op hands back the same
// array. Properties over random tag sets. LOCKED (`docs/agent/invariants.lock`): a builder never
// edits this file; changing an invariant is the owner's act.
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { applyTagToggle } from './tagScope'

const tagIdArb = fc.string({ minLength: 1, maxLength: 4 })
const currentArb = fc.uniqueArray(tagIdArb)

/** A set, a tag id (half the time one the set holds, when it holds any) and a direction. */
const opArb = currentArb.chain((current) =>
  fc.tuple(
    fc.constant(current),
    current.length > 0 ? fc.oneof(fc.constantFrom(...current), tagIdArb) : tagIdArb,
    fc.boolean()
  )
)

describe('applyTagToggle (I1, I2)', () => {
  it('every other id kept in order', () => {
    fc.assert(
      fc.property(opArb, ([current, tagId, on]) => {
        expect(applyTagToggle(current, tagId, on).filter((id) => id !== tagId)).toEqual(
          current.filter((id) => id !== tagId)
        )
      })
    )
  })

  it('on adds at the end, off removes', () => {
    fc.assert(
      fc.property(opArb, ([current, tagId, on]) => {
        const next = applyTagToggle(current, tagId, on)
        expect(next.includes(tagId)).toBe(on)
        // Turned on: the id is the last one (it was there and stayed, or it was appended).
        const appended = on && !current.includes(tagId)
        expect(appended ? next[next.length - 1] : tagId).toBe(tagId)
        expect(next.filter((id) => id === tagId).length).toBe(Number(on))
      })
    )
  })

  it('twice equals once', () => {
    fc.assert(
      fc.property(opArb, ([current, tagId, on]) => {
        const once = applyTagToggle(current, tagId, on)
        expect(applyTagToggle(once, tagId, on)).toEqual(once)
      })
    )
  })

  it('no-op returns the same reference', () => {
    fc.assert(
      fc.property(currentArb, tagIdArb, (current, tagId) => {
        const on = current.includes(tagId)
        expect(applyTagToggle(current, tagId, on)).toBe(current)
      })
    )
  })

  it('no-op returns the same reference for an id the set holds', () => {
    fc.assert(
      fc.property(
        currentArb
          .filter((c) => c.length > 0)
          .chain((c) => fc.tuple(fc.constant(c), fc.constantFrom(...c))),
        ([current, tagId]) => {
          expect(applyTagToggle(current, tagId, true)).toBe(current)
        }
      )
    )
  })
})
