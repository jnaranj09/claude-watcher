import { describe, expect, it } from 'vitest'
import { CHAT_SEND_REFUSALS, CHAT_STOP_REFUSALS } from '@shared/remote/chatInput'
import { sendLine, stopLine, textProblem } from './chatInputLines'

const retry = { line: 'Could not send the message. Try again.', terminal: false }
const noAnswer = {
  line: 'No answer from the desktop. Check Terminal before you send again.',
  terminal: true
}

describe('sendLine: the spec "Texts" table', () => {
  const want = {
    input_has_draft: { line: 'Finish or clear the draft in Terminal.', terminal: true },
    send_left_in_box: {
      line: 'Not sent. The message may still be in Terminal: finish or clear it there.',
      terminal: true
    },
    input_not_ready: {
      line: 'Claude is not ready for a message. Check Terminal.',
      terminal: true
    },
    claude_untested: {
      line: 'Chat cannot send to this claude version yet. Use Terminal.',
      terminal: true
    },
    input_recent: retry,
    send_in_progress: retry,
    send_not_confirmed: retry,
    input_no_room: {
      line: "Too long for the terminal's size now. Use Terminal.",
      terminal: true
    },
    session_not_live: { line: 'That session is no longer running.', terminal: false }
  }

  it('has a line for every refusal of chat.send', () => {
    expect(Object.keys(want).sort()).toEqual([...CHAT_SEND_REFUSALS].sort())
    for (const code of CHAT_SEND_REFUSALS) expect(sendLine(code)).toEqual(want[code])
  })

  it('a timeout or a lost connection says there is no answer', () => {
    expect(sendLine('rpc_timeout')).toEqual(noAnswer)
    expect(sendLine('not_connected')).toEqual(noAnswer)
  })

  it('any other code gets the default line', () => {
    const other = { line: 'Could not send the message.', terminal: false }
    expect(sendLine('internal')).toEqual(other)
    expect(sendLine('resync_timeout')).toEqual(other)
  })
})

describe('stopLine', () => {
  const want = {
    session_not_live: { line: 'That session is no longer running.', terminal: false },
    not_working: null,
    stop_recent: { line: 'Could not stop Claude. Try again.', terminal: false },
    stop_menu_open: {
      line: 'Could not stop Claude from Chat. Stop it in Terminal.',
      terminal: true
    }
  }

  it('has an answer for every refusal of chat.stop; not_working shows nothing', () => {
    expect(Object.keys(want).sort()).toEqual([...CHAT_STOP_REFUSALS].sort())
    for (const code of CHAT_STOP_REFUSALS) expect(stopLine(code)).toEqual(want[code])
  })

  it('any other failure gets the default line', () => {
    const other = { line: 'Could not stop Claude.', terminal: false }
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
