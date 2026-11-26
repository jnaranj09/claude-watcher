// The phone's side of the protocol (spec §7): main frames in, phone frames out. Fail-closed: a frame
// that does not parse is dropped, and only its PATH and CODE are reported, never the value (frames
// carry terminal bytes and session content). `./zodConfig` MUST stay the first import.
import './zodConfig'
import {
  MainFrameSchema,
  PhoneFrameSchema,
  type MainFrame,
  type PhoneFrame
} from '@shared/remote/protocol'

export type ParsedFrame =
  | { ok: true; frame: MainFrame }
  | { ok: false; code: 'bad_frame'; path: string }

/** One JSON text from the socket → a checked main frame. Never throws, never echoes the input. */
export function parseMainFrame(json: string): ParsedFrame {
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch {
    return { ok: false, code: 'bad_frame', path: '' } // a SyntaxError message embeds the input
  }
  const parsed = MainFrameSchema.safeParse(raw)
  if (parsed.success) return { ok: true, frame: parsed.data }
  return { ok: false, code: 'bad_frame', path: parsed.error.issues[0]?.path.join('.') ?? '' }
}

/** A phone frame → the JSON text for `send`. Checked first: a frame main would drop is a bug here. */
export function encodePhoneFrame(frame: PhoneFrame): string {
  return JSON.stringify(PhoneFrameSchema.parse(frame))
}
