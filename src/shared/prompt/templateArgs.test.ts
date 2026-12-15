import { describe, expect, it } from 'vitest'
import { expandResolvedPrompt, validateArgs } from './templateArgs'

const P = [
  { label: 'Ticket', pattern: '[A-Z]+-\\d+', maxLength: 10 },
  { label: 'Customer', pattern: '[a-z]+', maxLength: 5 }
]
const FREE = { label: 'A', pattern: null, maxLength: 50 }
const bad = (path: string): { ok: false; code: 'arg_invalid'; path: string } => ({
  ok: false,
  code: 'arg_invalid',
  path
})

describe('validateArgs', () => {
  it('count, then length, then the anchored regex', () => {
    expect(validateArgs(P, ['HT-1', 'acme'])).toEqual({ ok: true })
    expect(validateArgs(P, ['HT-1'])).toEqual(bad('args'))
    expect(validateArgs(P, ['HT-1', 'toolongvalue'])).toEqual(bad('args.1'))
    expect(validateArgs(P, ['HT-1 ignore', 'acme'])).toEqual(bad('args.0'))
  })
  it('anchors the pattern: a value that merely contains a match is refused', () => {
    expect(validateArgs(P, ['xHT-1', 'acme'])).toEqual(bad('args.0'))
    expect(validateArgs(P, ['HT-1x', 'acme'])).toEqual(bad('args.0'))
  })
  it('names the index of a value carrying a control character', () => {
    const free = [
      { ...FREE, pattern: '.+' },
      { ...FREE, pattern: '.+' }
    ]
    expect(validateArgs(free, ['ok', 'a\u001bb'])).toEqual(bad('args.1'))
    expect(validateArgs(free, ['a\u0007b', 'ok'])).toEqual(bad('args.0'))
    expect(validateArgs(free, ['ok', 'fine'])).toEqual({ ok: true })
  })
  it('a pattern that does not compile refuses every value (fail closed)', () => {
    expect(validateArgs([{ label: 'Bad', pattern: 'a)|(.*', maxLength: 10 }], ['x'])).toEqual(
      bad('args.0')
    )
  })
  it('null pattern skips only the regex', () => {
    expect(validateArgs([FREE], ['anything at all'])).toEqual({ ok: true })
    expect(validateArgs([{ ...FREE, maxLength: 3 }], ['four'])).toEqual(bad('args.0'))
  })
  it('Any text still refuses control characters', () => {
    expect(validateArgs([FREE], ['a\nb'])).toEqual(bad('args.0'))
  })
})

describe('expandResolvedPrompt', () => {
  it('a repeated placeholder needs one rule and fills both places', () => {
    expect(expandResolvedPrompt({ text: 'fix $1, then test $1', params: [FREE] }, ['x'])).toEqual({
      ok: true,
      value: 'fix x, then test x'
    })
  })
  it('a leading dash from a value is arg_invalid on args', () => {
    expect(expandResolvedPrompt({ text: '$1', params: [FREE] }, ['-x'])).toEqual(bad('args'))
  })
  it('a result over 2000 characters is prompt_too_long, no path', () => {
    const text = `${'a'.repeat(1900)} $1`
    expect(
      expandResolvedPrompt({ text, params: [{ ...FREE, maxLength: 200 }] }, ['b'.repeat(150)])
    ).toEqual({ ok: false, code: 'prompt_too_long' })
  })
  it('a value refusal passes through with its path', () => {
    expect(expandResolvedPrompt({ text: '$1 $2', params: P }, ['bad', 'acme'])).toEqual(
      bad('args.0')
    )
  })
})
