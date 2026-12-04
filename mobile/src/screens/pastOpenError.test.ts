import { describe, expect, it } from 'vitest'
import { WORDS } from '../copy'
import { RpcError } from '../connection/rpc'
import { isAlreadyOpen, pastOpenErrorLine } from './pastOpenError'

describe('pastOpenErrorLine', () => {
  it.each([
    ['session_not_found', 'That session is no longer in the history'],
    ['folder_missing', 'That folder no longer exists'],
    ['already_open', 'That session is already open'],
    [
      'transcript_missing',
      'Claude no longer has this conversation. Forget it on the desktop to remove it from the list'
    ],
    [
      'session_running_elsewhere',
      'This session is running in another terminal. Close it there first'
    ],
    ['claude_version', WORDS.pastClaudeVersion()]
  ] as const)('%s says its own line', (code, line) => {
    expect(pastOpenErrorLine(new RpcError(code, 409))).toBe(line)
  })

  it('the claude version line names the version the desktop names', () => {
    expect(WORDS.pastClaudeVersion()).toMatch(
      /^Update claude to \d+\.\d+\.\d+ or newer to open a past session$/
    )
  })

  it.each([
    new RpcError('hooks_unavailable', 503),
    new RpcError('rpc_timeout', null),
    new Error('x')
  ])('any other failure says the generic line', (err) => {
    expect(pastOpenErrorLine(err)).toBe('Could not open the session')
  })
})

describe('isAlreadyOpen', () => {
  it('is true only for already_open', () => {
    expect(isAlreadyOpen(new RpcError('already_open', 409))).toBe(true)
    expect(isAlreadyOpen(new RpcError('folder_missing', 409))).toBe(false)
    expect(isAlreadyOpen(new Error('already_open'))).toBe(false)
  })
})
