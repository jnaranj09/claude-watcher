// Invariant I5, the text rule (spec 2026-12-21 "Invariants" and "The text rule", approved by the
// owner at approve-spec). Owner task: Task 2 (`SendTextSchema`, `src/shared/schemas/send.ts`).
// I5: no byte outside the text rule reaches the pty from a send. The rule: 1 to 500 characters
// (code points), one line, no C0 control, no DEL, no C1, not blank, not starting with `!` (S8,
// shell mode), and a slash command must carry an argument (S7, a bare one can run another command).
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { SendTextSchema } from './send'

describe('I5: SendTextSchema refuses every text outside the rule', () => {
  it.each([
    { label: 'empty', text: '' },
    { label: 'blank', text: '   ' },
    { label: 'NUL inside', text: 'claim\u00003' },
    { label: 'LF inside', text: 'claim\n3' },
    { label: 'CR inside', text: 'claim\r3' },
    { label: 'TAB inside', text: 'claim\t3' },
    { label: 'ESC inside', text: 'claim\u001b3' },
    { label: 'DEL inside', text: 'claim\u007f3' },
    { label: 'C1 NEL inside', text: 'claim\u00853' },
    { label: 'shell mode', text: '!ls' },
    { label: 'a bare slash command', text: '/cost' },
    { label: '501 characters', text: 'x'.repeat(501) },
    { label: '501 astral characters', text: '😀'.repeat(501) }
  ])('refuses $label', ({ text }) => {
    expect(SendTextSchema.safeParse(text).success).toBe(false)
  })

  it.each([
    { label: 'a slash command with an argument', text: '/pm claim 3' },
    { label: '500 characters', text: 'x'.repeat(500) },
    { label: '500 astral characters', text: '😀'.repeat(500) },
    { label: 'accents and Spanish punctuation', text: 'hola, ¿qué tal?' }
  ])('accepts $label', ({ text }) => {
    expect(SendTextSchema.safeParse(text).success).toBe(true)
  })

  it('refuses any text holding a code point below 0x20 or in 0x7f–0x9f', () => {
    const controlArb = fc
      .oneof(fc.integer({ min: 0x00, max: 0x1f }), fc.integer({ min: 0x7f, max: 0x9f }))
      .map((cp) => String.fromCodePoint(cp))
    fc.assert(
      fc.property(
        fc.string({ maxLength: 40 }),
        controlArb,
        fc.string({ maxLength: 40 }),
        (before, control, after) => {
          expect(SendTextSchema.safeParse(`claim ${before}${control}${after} 3`).success).toBe(
            false
          )
        }
      ),
      { numRuns: 1000 }
    )
  })
})
