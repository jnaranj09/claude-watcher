import { describe, it, expect } from 'vitest'
import { PathCheckSchema, PathOpenSchema } from './filePath'

describe('file path schemas', () => {
  it('PathCheckSchema accepts a terminal id and up to 50 candidates', () => {
    expect(PathCheckSchema.parse({ terminalId: 't', candidates: ['a.ts'] })).toEqual({
      terminalId: 't',
      candidates: ['a.ts']
    })
    const fifty = Array.from({ length: 50 }, () => 'a')
    expect(PathCheckSchema.safeParse({ terminalId: 't', candidates: fifty }).success).toBe(true)
  })

  it('PathCheckSchema refuses 51 candidates, an extra key, empty and oversized strings', () => {
    const fiftyOne = Array.from({ length: 51 }, () => 'a')
    expect(PathCheckSchema.safeParse({ terminalId: 't', candidates: fiftyOne }).success).toBe(false)
    expect(PathCheckSchema.safeParse({ terminalId: 't', candidates: [], x: 1 }).success).toBe(false)
    expect(PathCheckSchema.safeParse({ terminalId: '', candidates: [] }).success).toBe(false)
    expect(PathCheckSchema.safeParse({ terminalId: 't', candidates: [''] }).success).toBe(false)
    expect(
      PathCheckSchema.safeParse({ terminalId: 't', candidates: ['a'.repeat(4097)] }).success
    ).toBe(false)
  })

  it('PathOpenSchema takes terminalId + text only', () => {
    expect(PathOpenSchema.parse({ terminalId: 't', text: 'a.ts:3' })).toEqual({
      terminalId: 't',
      text: 'a.ts:3'
    })
    expect(PathOpenSchema.safeParse({ terminalId: 't', text: 'a', x: 1 }).success).toBe(false)
    expect(PathOpenSchema.safeParse({ terminalId: 't', text: '' }).success).toBe(false)
    expect(PathOpenSchema.safeParse({ terminalId: 't' }).success).toBe(false)
    expect(PathOpenSchema.safeParse({ terminalId: 'a'.repeat(201), text: 'a' }).success).toBe(false)
  })
})
