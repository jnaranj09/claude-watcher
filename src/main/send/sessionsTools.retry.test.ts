// The retry class has one owner, `SEND_RETRYABLE` (F18 final review F9): the line claude reads
// after `Not sent: <code>.` tells it to try again exactly when that code is retryable, so the MCP
// door and the API's `sessions.send` description (built from the same table) never disagree.
import { describe, expect, it } from 'vitest'
import { SEND_RETRYABLE, type SendRefusal } from './guardedSend'
import { NOT_SENT_LINES } from './sessionsTools'

const CODES = Object.keys(SEND_RETRYABLE) as SendRefusal[]

describe('send_to_session lines follow the retry class', () => {
  it.each(CODES)('%s: the line says "try again" exactly when it is retryable', (code) => {
    expect(/\btry again\b/.test(NOT_SENT_LINES[code])).toBe(SEND_RETRYABLE[code])
  })

  it.each(CODES.filter((code) => !SEND_RETRYABLE[code]))(
    '%s: a code not to retry tells the agent what stops it instead',
    (code) => {
      expect(NOT_SENT_LINES[code]).toMatch(/do not retry|the operator must|takes no sent text/)
    }
  )
})
