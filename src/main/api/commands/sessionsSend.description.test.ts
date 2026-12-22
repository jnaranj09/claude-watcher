// What `sessions.send` tells a caller in its published description: every refusal code, and which
// 409s to retry. The codes are written out here on purpose, not derived from `API_ERROR_CODES`.
import { describe, expect, it } from 'vitest'
import { sessionsSendCommand } from './sessionsSend'

const RETRYABLE = [
  'session_not_live',
  'input_not_ready',
  'input_has_draft',
  'input_recent',
  'send_in_progress',
  'send_not_confirmed'
]
const NOT_RETRYABLE = ['send_left_in_box', 'claude_untested']
const NOT_A_409 = ['session_not_found', 'session_not_scripted']

const description = sessionsSendCommand.description ?? ''

const codesIn = (text: string): string[] =>
  [...text.matchAll(/`([a-z_]+)`/g)].map((m) => m[1] ?? '')

describe('sessions.send description', () => {
  it.each([...RETRYABLE, ...NOT_RETRYABLE, ...NOT_A_409])('names %s', (code) => {
    expect(description).toContain(`\`${code}\``)
  })

  it('calls exactly the six retryable 409 codes retryable', () => {
    const [before, afterRetry = ''] = description.split('409, retry later:')
    const [retry = '', doNotRetry = ''] = afterRetry.split('409, do not retry:')
    expect(before).not.toBe(description)
    expect(codesIn(retry).sort()).toEqual([...RETRYABLE].sort())
    expect(codesIn(doNotRetry).sort()).toEqual([...NOT_RETRYABLE].sort())
  })
})
