// The one line a guarded send types into a card (ADR 0005: a `Scripted` card; ADR 0006: the phone's
// `chat.send`, any card), and the `sessions.send` request and response shapes. OUR shapes (fail-closed, `.strict()`). The text is
// SENSITIVE: never log it or echo it back; a refusal is the rule's code only.
import { z } from 'zod'
import { isLineUnsafe } from './launch'

export const SEND_TEXT_MAX = 500

const codePoints = (text: string): number => [...text].length
const holdsLineUnsafe = (text: string): boolean =>
  [...text].some((ch) => isLineUnsafe(ch.codePointAt(0) ?? 0))

export const SendTextSchema: z.ZodType<string> = z
  .string()
  // The order is the order of the issues, so the first one names the most basic broken rule.
  // 1..500 characters, counted as code points (an astral character is one).
  .refine((t) => t !== '', { error: 'text_empty' })
  .refine((t) => codePoints(t) <= SEND_TEXT_MAX, { error: 'text_too_long' })
  // One line: a control byte (C0, DEL, C1) would act as a key inside claude's terminal, and a
  // Unicode line or paragraph separator (U+2028, U+2029) may be read as a line break.
  .refine((t) => !holdsLineUnsafe(t), { error: 'text_control' })
  // Not blank.
  .refine((t) => t.trim() !== '', { error: 'text_empty' })
  // Spike S8: a leading `!` puts claude's box in shell mode.
  .refine((t) => !t.startsWith('!'), { error: 'text_shell' })
  // Spike S7: a bare slash command can run another command; one with an argument is fine. Tested
  // trimmed: spaces around it do not give it an argument.
  .refine((t) => !/^\/\S+$/.test(t.trim()), { error: 'text_bare_command' })

export const SessionsSendParamsSchema = z.object({ id: z.string().min(1) }).strict()
export const SessionsSendBodySchema = z.object({ text: SendTextSchema }).strict()
export const SessionsSendOutputSchema = z.object({ sent: z.literal(true) }).strict()
