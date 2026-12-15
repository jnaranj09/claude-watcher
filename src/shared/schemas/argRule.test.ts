import { describe, it, expect } from 'vitest'
import { ARG_RULES_MAX, ArgRuleSchema } from './argRule'

const RULE = { label: 'Ticket', pattern: '[A-Z]+-\\d+', maxLength: 12 }

describe('ArgRuleSchema', () => {
  it('parses a rule with a pattern', () => {
    expect(ArgRuleSchema.parse(RULE)).toEqual(RULE)
  })

  it('pattern null means any text and parses', () => {
    expect(ArgRuleSchema.parse({ ...RULE, pattern: null })).toEqual({ ...RULE, pattern: null })
  })

  it('an empty pattern fails (null is the way to say any text)', () => {
    expect(ArgRuleSchema.safeParse({ ...RULE, pattern: '' }).success).toBe(false)
  })

  it('an uncompilable pattern fails with param_pattern_invalid', () => {
    const r = ArgRuleSchema.safeParse({ ...RULE, pattern: '(' })
    expect(r.success).toBe(false)
    expect(!r.success && r.error.issues[0]?.message).toBe('param_pattern_invalid')
  })

  it('maxLength 0 and 201 fail, 1 and 200 pass', () => {
    expect(ArgRuleSchema.safeParse({ ...RULE, maxLength: 0 }).success).toBe(false)
    expect(ArgRuleSchema.safeParse({ ...RULE, maxLength: 201 }).success).toBe(false)
    expect(ArgRuleSchema.safeParse({ ...RULE, maxLength: 1 }).success).toBe(true)
    expect(ArgRuleSchema.safeParse({ ...RULE, maxLength: 200 }).success).toBe(true)
  })

  it('a rule holds at most 9', () => {
    expect(ARG_RULES_MAX).toBe(9)
  })
})
