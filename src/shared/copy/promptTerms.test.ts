import { describe, expect, it } from 'vitest'
import { argProblemLine, PROMPT_TERMS } from './promptTerms'

const rules = [
  { label: 'Ticket', pattern: '[A-Z]+-\\d+', maxLength: 10 },
  { label: 'Language', pattern: null, maxLength: 5 }
]
const r = { text: 'fix $1 in $2', params: rules }

describe('argProblemLine', () => {
  it.each([
    [['HT-1', ''], '$2 Language is empty. Fill every value, or press Skip prompt.'],
    [['HT-1', '   '], '$2 Language is empty. Fill every value, or press Skip prompt.'],
    [['HT-1', 'toolong'], '$2 Language is too long.'],
    [['nope', 'en'], '$1 Ticket does not match its pattern.'],
    [['HT-1', 'a\nb'], '$2 Language does not match its pattern.']
  ])('%j -> %s', (args, line) => {
    expect(argProblemLine(r, args)).toBe(line)
  })

  it('reports the first index in order', () => {
    expect(argProblemLine(r, ['', 'toolong'])).toBe(
      '$1 Ticket is empty. Fill every value, or press Skip prompt.'
    )
  })
  it('a leading dash names the first placeholder in the text', () => {
    const free = [
      { label: 'A', pattern: null, maxLength: 20 },
      { label: 'B', pattern: null, maxLength: 20 }
    ]
    expect(argProblemLine({ text: '$2 then $1', params: free }, ['x', '-y'])).toBe(
      'The prompt would start with -. Change $2 B.'
    )
  })
  it('a too-long expansion', () => {
    const free = [{ label: 'A', pattern: null, maxLength: 200 }]
    expect(
      argProblemLine({ text: `${'a'.repeat(1900)} $1`, params: free }, ['b'.repeat(150)])
    ).toBe(PROMPT_TERMS.tooLongWithValues)
  })
  it('null when fine', () => {
    expect(argProblemLine(r, ['HT-1', 'en'])).toBeNull()
  })
})
