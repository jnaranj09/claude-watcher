import { describe, it, expect } from 'vitest'
import {
  DEFAULT_PARAM_MAX,
  isRowComplete,
  isRowEmpty,
  rowToRule,
  syncParamRows,
  toParamDraft,
  type ParamDraft
} from './paramDrafts'

const row = (over: Partial<ParamDraft> = {}): ParamDraft => ({
  label: '',
  pattern: '',
  maxLength: '',
  anyText: false,
  ...over
})

describe('paramDrafts', () => {
  it('rowToRule: Any text saves pattern null', () => {
    expect(rowToRule(row({ label: 'Lang', pattern: 'x', maxLength: '30', anyText: true }))).toEqual(
      {
        label: 'Lang',
        pattern: null,
        maxLength: 30
      }
    )
  })
  it('rowToRule: an empty max length saves 200', () => {
    expect(rowToRule(row({ label: 'T', pattern: 'x' })).maxLength).toBe(200)
  })
  it('a max length alone is content, so the row is not empty', () => {
    expect(isRowEmpty(row())).toBe(true)
    expect(isRowEmpty(row({ maxLength: '5' }))).toBe(false)
    expect(isRowEmpty(row({ anyText: true }))).toBe(false)
  })
  it('a row is complete with a label and a pattern or Any text', () => {
    expect(isRowComplete(row({ label: 'T', pattern: 'x' }))).toBe(true)
    expect(isRowComplete(row({ label: 'T', anyText: true }))).toBe(true)
    expect(isRowComplete(row({ label: 'T' }))).toBe(false)
    expect(isRowComplete(row({ pattern: 'x' }))).toBe(false)
  })
  it('toParamDraft turns a null pattern into Any text', () => {
    expect(toParamDraft({ label: 'T', pattern: null, maxLength: 20 })).toEqual({
      label: 'T',
      pattern: '',
      maxLength: '20',
      anyText: true
    })
  })
  it('syncParamRows pads with the given max (default 50), keeping typed rows', () => {
    const one = [row({ label: 'A', pattern: 'x', maxLength: '9' })]
    expect(syncParamRows(one, 2)[1]?.maxLength).toBe(DEFAULT_PARAM_MAX)
    expect(syncParamRows(one, 2, '')[1]).toEqual(row())
    expect(syncParamRows(one, 0, '')).toEqual([])
  })
})
