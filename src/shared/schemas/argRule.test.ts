import { describe, it, expect } from 'vitest'
import { ARG_RULES_MAX, ArgRuleSchema } from './argRule'
import { ShortcutSchema } from './shortcut'
import { TemplateSchema } from './template'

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

describe('the rule cap on a stored template and shortcut', () => {
  const NINE_TEXT = 'Do $1 $2 $3 $4 $5 $6 $7 $8 $9'
  const rules = (n: number): unknown[] => Array.from({ length: n }, () => RULE)
  const template = (params: unknown[]): unknown => ({
    id: 't1',
    name: 'api',
    cwd: '/w',
    model: null,
    permissionMode: null,
    effort: null,
    initialPrompt: NINE_TEXT,
    params
  })
  const shortcut = (params: unknown[]): unknown => ({
    id: 's1',
    name: 'fix',
    alias: 'fix',
    text: NINE_TEXT,
    params
  })
  it.each([
    { name: 'template', schema: TemplateSchema, build: template },
    { name: 'shortcut', schema: ShortcutSchema, build: shortcut }
  ])('a $name with 9 rules parses, one with 10 fails too_big at params', ({ schema, build }) => {
    expect(schema.safeParse(build(rules(9))).success).toBe(true)
    const ten = schema.safeParse(build(rules(10)))
    expect(ten.success).toBe(false)
    expect(
      ten.error?.issues.some((i) => i.code === 'too_big' && i.path.join('.') === 'params')
    ).toBe(true)
  })
})
