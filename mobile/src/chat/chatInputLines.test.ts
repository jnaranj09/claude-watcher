import { describe, expect, it } from 'vitest'
import { CHAT_SEND_REFUSALS, CHAT_STOP_REFUSALS } from '@shared/remote/chatInput'
import { sendReason, stopLine, textProblem } from './chatInputLines'

describe('sendReason: the spec "Texts" table', () => {
  const want = {
    input_has_draft: 'Finish or clear the draft in Terminal.',
    send_left_in_box: 'The message may still be in Terminal: finish or clear it there.',
    input_not_ready: 'Claude is not ready for a message. Check Terminal.',
    claude_untested: 'Chat cannot send to this claude version yet. Use Terminal.',
    input_recent: null,
    send_in_progress: null,
    send_not_confirmed: null,
    input_no_room: "Too long for the terminal's size now. Use Terminal.",
    session_not_live: 'That session is no longer running.'
  }

  it('has an answer for every refusal of chat.send', () => {
    expect(Object.keys(want).sort()).toEqual([...CHAT_SEND_REFUSALS].sort())
    for (const code of CHAT_SEND_REFUSALS) expect(sendReason(code)).toBe(want[code])
  })

  it('any other code has no reason', () => {
    expect(sendReason('internal')).toBeNull()
    expect(sendReason('resync_timeout')).toBeNull()
  })
})

describe('stopLine', () => {
  const want = {
    session_not_live: 'That session is no longer running.',
    not_working: null,
    stop_recent: 'Could not stop Claude. Try again.',
    stop_menu_open: 'Could not stop Claude from Chat. Stop it in Terminal.'
  }

  it('has an answer for every refusal of chat.stop; not_working shows nothing', () => {
    expect(Object.keys(want).sort()).toEqual([...CHAT_STOP_REFUSALS].sort())
    for (const code of CHAT_STOP_REFUSALS) expect(stopLine(code)).toEqual(want[code])
  })

  it('any other failure gets the default line', () => {
    const other = 'Could not stop Claude.'
    expect(stopLine('internal')).toEqual(other)
    expect(stopLine('rpc_timeout')).toEqual(other)
    expect(stopLine('not_connected')).toEqual(other)
  })
})

describe('textProblem: the desktop text rule, run on the phone', () => {
  it('passes a plain text, a slash command with an argument and 500 characters', () => {
    for (const text of ['fix it', '/review the diff', 'a'.repeat(500), '😀'.repeat(500)])
      expect(textProblem(text)).toBeNull()
  })

  it('an empty or blank box shows no reason', () => {
    expect(textProblem('')).toBeNull()
    expect(textProblem('   ')).toBeNull()
  })

  it('over 500 characters is too_long, also when another rule is broken too', () => {
    expect(textProblem('a'.repeat(501))).toBe('too_long')
    expect(textProblem('!' + 'a'.repeat(500))).toBe('too_long')
  })

  it('a leading !, a bare slash command and a control character belong in Terminal', () => {
    for (const text of ['!ls', '/clear', ' /clear ', 'a\tb', 'a\u2028b'])
      expect(textProblem(text)).toBe('terminal_only')
  })
})
