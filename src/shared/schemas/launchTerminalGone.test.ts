import { describe, expect, it } from 'vitest'
import { LaunchTerminalGoneSchema } from './launch'

describe('LaunchTerminalGoneSchema', () => {
  it('accepts a terminal id and nothing else', () => {
    expect(LaunchTerminalGoneSchema.parse({ terminalId: 'launch-1' })).toEqual({
      terminalId: 'launch-1'
    })
  })

  it.each([
    ['a blank id', { terminalId: '' }],
    ['no id', {}],
    ['a non-string id', { terminalId: 7 }],
    ['an extra field', { terminalId: 'a', label: 'x' }]
  ])('rejects %s', (_name, value) => {
    expect(LaunchTerminalGoneSchema.safeParse(value).success).toBe(false)
  })
})
