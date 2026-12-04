// The session list's flat keyed entries and their motion helpers (phone-motion D4).
import { describe, expect, it } from 'vitest'
import type { RemoteSession } from '@shared/remote/protocol'
import { motion } from '../ui/tokens'
import { columnsById, entryDelay, listEntries, poppedIds } from './listItems'
import type { ColumnKey } from './sessionModel'

const card = (id: string, column: ColumnKey): RemoteSession => ({
  id,
  sessionName: id,
  projectPath: '/p',
  status: 'Working',
  column,
  enteredColumnAt: 1,
  pid: 1,
  workspaceId: 'w',
  tagIds: [],
  terminalId: `t-${id}`
})

describe('listEntries', () => {
  it('is one sequence in column order, a header only before a non-empty column', () => {
    const entries = listEntries({
      'needs-you': [card('n1', 'needs-you')],
      working: [],
      idle: [card('i1', 'idle'), card('i2', 'idle')]
    })
    expect(entries.map((e) => e.key)).toEqual(['header:needs-you', 'n1', 'header:idle', 'i1', 'i2'])
    expect(entries[2]).toEqual({ key: 'header:idle', column: 'idle', count: 2 })
    expect(entries[1]).toMatchObject({ key: 'n1', column: 'needs-you' })
  })

  it('is empty for empty columns', () => {
    expect(listEntries({ 'needs-you': [], working: [], idle: [] })).toEqual([])
  })
})

describe('entryDelay', () => {
  it('staggers by motion.stagger and stops at the cap', () => {
    expect(entryDelay(0)).toBe(0)
    expect(entryDelay(7)).toBe(7 * motion.stagger)
    expect(entryDelay(8)).toBe((motion.staggerCap - 1) * motion.stagger)
    expect(entryDelay(20)).toBe((motion.staggerCap - 1) * motion.stagger)
  })
})

describe('poppedIds', () => {
  it('pops a card that moved into needs-you from another column', () => {
    expect(poppedIds({ a: 'working', b: 'idle' }, { a: 'needs-you', b: 'needs-you' })).toEqual([
      'a',
      'b'
    ])
  })

  it('does not pop a card that stays in needs-you, a new card, or a move elsewhere', () => {
    expect(
      poppedIds({ a: 'needs-you', c: 'working' }, { a: 'needs-you', b: 'needs-you', c: 'idle' })
    ).toEqual([])
  })
})

describe('columnsById', () => {
  it('maps each shown session to its column', () => {
    expect(
      columnsById({
        'needs-you': [card('n', 'needs-you')],
        working: [card('w', 'working')],
        idle: []
      })
    ).toEqual({ n: 'needs-you', w: 'working' })
  })
})
