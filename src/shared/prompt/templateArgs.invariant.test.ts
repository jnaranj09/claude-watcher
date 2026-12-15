// Invariant I2a of a template's prompt from a shortcut (spec 2026-12-14 "Invariants", ADR 0002):
// an outside caller's values never make the expanded prompt start with `-` (`/^\s*-/` included),
// for any rules, null patterns included. Property over random texts, rules and values. LOCKED
// (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is the
// owner's act.
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { scanPlaceholders } from '../schemas/shortcut'
import { expandResolvedPrompt } from './templateArgs'

const ruleArb = fc.record({
  label: fc.constant('a'),
  pattern: fc.constantFrom(null, '.*', '[-a-z ]*', ' ?-.*'),
  maxLength: fc.integer({ min: 1, max: 200 })
})

const valueArb = fc.oneof(
  fc.string(),
  fc.constantFrom('-x', ' -x', '\t-', '--dangerously-skip-permissions')
)

/** A text, one rule per `$n` it uses, and one value per rule. */
const caseArb = fc.constantFrom('$1', ' $1', '$1 then $2', 'x $1', '$2 $1').chain((text) => {
  const n = scanPlaceholders(text).numbers.size
  return fc.record({
    text: fc.constant(text),
    params: fc.array(ruleArb, { minLength: n, maxLength: n }),
    args: fc.array(valueArb, { minLength: n, maxLength: n })
  })
})

const FREE_RULE = { label: 'a', pattern: null, maxLength: 200 }

describe('expandResolvedPrompt never lets a value lead with a dash (I2a)', () => {
  it('an accepted result never starts with a dash', () => {
    fc.assert(
      fc.property(caseArb, ({ text, params, args }) => {
        const r = expandResolvedPrompt({ text, params }, args)
        expect(r.ok && /^\s*-/.test(r.value)).toBe(false)
      }),
      { numRuns: 1000 }
    )
  })

  it.each(['-x', ' -x', '--dangerously-skip-permissions'])(
    'a free `$1` filled with %j is arg_invalid on the whole args',
    (value) => {
      expect(expandResolvedPrompt({ text: '$1', params: [FREE_RULE] }, [value])).toEqual({
        ok: false,
        code: 'arg_invalid',
        path: 'args'
      })
    }
  )

  it('a control character is refused per index first (args.0)', () => {
    expect(expandResolvedPrompt({ text: '$1', params: [FREE_RULE] }, ['\t-'])).toEqual({
      ok: false,
      code: 'arg_invalid',
      path: 'args.0'
    })
  })
})
