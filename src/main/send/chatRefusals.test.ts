// The refusal codes the phone words (`shared/remote/chatInput.ts`) are exactly the ones main can
// answer `chat.send` and `chat.stop` with: checked by type (typecheck) and by value.
import { describe, expect, expectTypeOf, it } from 'vitest'
import {
  CHAT_SEND_REFUSALS,
  CHAT_STOP_REFUSALS,
  type ChatSendRefusal,
  type ChatStopRefusal
} from '../../shared/remote/chatInput'
import { SEND_RETRYABLE } from './guardedSend'
import type { PhoneSendResult } from './sendWiring'
import type { StopRefusal } from './stopTurn'

/** The phone's door skips the Scripted check, so it never answers `session_not_scripted`. */
type MainSendRefusal = Exclude<
  Extract<PhoneSendResult, { ok: false }>['code'],
  'session_not_scripted'
>

const sorted = (codes: readonly string[]): string[] => [...codes].sort()

describe('the phone refusal codes', () => {
  it('chat.send: every code of the guarded send but session_not_scripted, and input_no_room', () => {
    expectTypeOf<ChatSendRefusal>().toEqualTypeOf<MainSendRefusal>()
    const core = Object.keys(SEND_RETRYABLE).filter((c) => c !== 'session_not_scripted')
    expect(sorted(CHAT_SEND_REFUSALS)).toEqual(sorted([...core, 'input_no_room']))
  })

  it('chat.stop: every StopRefusal', () => {
    expectTypeOf<ChatStopRefusal>().toEqualTypeOf<StopRefusal>()
    const all: Record<StopRefusal, true> = {
      session_not_live: true,
      not_working: true,
      stop_recent: true,
      stop_menu_open: true
    }
    expect(sorted(CHAT_STOP_REFUSALS)).toEqual(sorted(Object.keys(all)))
  })
})
