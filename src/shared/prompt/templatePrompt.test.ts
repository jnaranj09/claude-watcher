import { describe, expect, it } from 'vitest'
import { qualifiesForTemplate, resolveTemplatePrompt } from './templatePrompt'
import type { Shortcut } from '../schemas/shortcut'

const rule = { label: 'Lang', pattern: null, maxLength: 20 }
const sc = (over: Partial<Shortcut> = {}): Shortcut => ({
  id: 's1',
  name: 'Fix',
  alias: 'fix',
  text: 'plain',
  params: [],
  workspaceId: null,
  favorite: false,
  ...over
})

describe('qualifiesForTemplate', () => {
  it.each([
    ['rest', { text: 'run $*' }, null],
    ['rules', { text: 'fix $1', params: [] }, null],
    ['rules', { text: 'plain', params: [rule] }, null],
    ['leading_dash', { text: '-x' }, null],
    ['leading_dash', { text: '  -x' }, null],
    ['scope', { workspaceId: 'w1' }, null],
    ['scope', { workspaceId: 'w1' }, 'w2']
  ] as [string, Partial<Shortcut>, string | null][])('refuses with %s', (reason, over, tplWs) => {
    expect(qualifiesForTemplate(sc(over), tplWs)).toEqual({ ok: false, reason })
  })

  it('checks in the order rest, rules, leading_dash, scope', () => {
    expect(qualifiesForTemplate(sc({ text: '-$*', workspaceId: 'w1' }), null)).toEqual({
      ok: false,
      reason: 'rest'
    })
    expect(qualifiesForTemplate(sc({ text: '-$1', workspaceId: 'w1' }), null)).toEqual({
      ok: false,
      reason: 'rules'
    })
    expect(qualifiesForTemplate(sc({ text: '-x', workspaceId: 'w1' }), null)).toEqual({
      ok: false,
      reason: 'leading_dash'
    })
  })

  it.each([
    ['plain with no rules', sc(), null],
    ['$1 with one rule', sc({ text: 'fix $1', params: [rule] }), null],
    ['a global shortcut for a w1 template', sc(), 'w1'],
    ['a w1 shortcut for a w1 template', sc({ workspaceId: 'w1' }), 'w1']
  ])('passes %s', (_n, s, ws) => {
    expect(qualifiesForTemplate(s, ws)).toEqual({ ok: true })
  })
})

describe('resolveTemplatePrompt', () => {
  const base = { initialPrompt: null, params: [], promptShortcutId: null, workspaceId: null }

  it('an inline prompt is ready with the template own text and rules', () => {
    const r = resolveTemplatePrompt({ ...base, initialPrompt: 'do $1', params: [rule] }, [])
    expect(r).toEqual({ kind: 'ready', text: 'do $1', params: [rule] })
  })
  it('no prompt and no link is none', () => {
    expect(resolveTemplatePrompt(base, [sc()])).toEqual({ kind: 'none' })
  })
  it('a link to a missing id is broken missing', () => {
    expect(resolveTemplatePrompt({ ...base, promptShortcutId: 'gone' }, [sc()])).toEqual({
      kind: 'broken',
      reason: 'missing'
    })
  })
  it('a link to a $* shortcut is broken unqualified', () => {
    const r = resolveTemplatePrompt({ ...base, promptShortcutId: 's1' }, [sc({ text: 'a $*' })])
    expect(r).toEqual({ kind: 'broken', reason: 'unqualified' })
  })
  it('a link to a fitting shortcut is ready with its text and rules', () => {
    const s = sc({ text: 'fix $1', params: [rule] })
    expect(resolveTemplatePrompt({ ...base, promptShortcutId: 's1' }, [s])).toEqual({
      kind: 'ready',
      text: 'fix $1',
      params: [rule]
    })
  })
})
