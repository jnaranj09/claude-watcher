// Scripted sessions (ADR 0005, F18 Task 6): the archive record keeps the card's `scripted` and
// the launch's `canSend`, so a Resume after archive comes back scripted and able to send.
import { describe, expect, it, vi } from 'vitest'
import { launchedSession } from '../../__fixtures__/fakeSessions'
import { applyRemovalReason, buildPastSessionRecord } from './pastSessionRecord'
import { recordRemoval } from '../window/goalWiring'

const ID = 'sess-1'

describe('buildPastSessionRecord keeps the scripted flags', () => {
  it('a scripted card that could send: both literals on the record', () => {
    const record = buildPastSessionRecord(launchedSession(ID, { scripted: true }), 5, false, true)
    expect(record).toMatchObject({ scripted: true, canSend: true })
  })

  it('a plain card with the three-argument call: neither key', () => {
    const record = buildPastSessionRecord(launchedSession(ID), 5, false)
    expect(record).not.toHaveProperty('scripted')
    expect(record).not.toHaveProperty('canSend')
  })

  it('scripted alone and canSend alone are kept apart', () => {
    expect(buildPastSessionRecord(launchedSession(ID, { scripted: true }), 5)).not.toHaveProperty(
      'canSend'
    )
    expect(buildPastSessionRecord(launchedSession(ID), 5, false, true)).not.toHaveProperty(
      'scripted'
    )
  })
})

describe('the archive asks couldSend', () => {
  it('applyRemovalReason writes canSend when couldSend says yes for that id', () => {
    const store = { archive: vi.fn(), remove: vi.fn() }
    applyRemovalReason(
      'archive',
      ID,
      launchedSession(ID),
      store,
      5,
      () => false,
      (id) => id === ID
    )
    expect(store.archive.mock.calls[0]?.[0]).toMatchObject({ canSend: true })
  })

  it('recordRemoval passes its couldSend dep to the archive record', () => {
    const store = { archive: vi.fn(), remove: vi.fn() }
    recordRemoval(
      {
        pastSessions: store,
        tokens: { markDoneFor: () => false },
        couldSend: (id) => id === ID,
        now: () => 5
      },
      'archive',
      ID,
      launchedSession(ID, { scripted: true })
    )
    expect(store.archive.mock.calls[0]?.[0]).toMatchObject({ scripted: true, canSend: true })
  })
})
