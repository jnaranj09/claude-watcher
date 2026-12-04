// Pairing (spec §6): the QR code carries `{v:1, host, port, code}`; the phone claims it with
// `POST /v1/remote/pair {code, deviceName}` and gets the device token, which goes to
// `expo-secure-store` (`tokenStore.ts`) and never into a URL or a log.
import { z } from 'zod'
import { REMOTE_PAIR_PATH, REMOTE_WS_PATH } from './constants'

/** What the QR code says. Checked fail-closed: a QR code that is not ours is `invalid_qr`. */
const QrPayloadSchema = z
  .object({
    v: z.literal(1),
    host: z.string().min(1).max(255),
    port: z.number().int().min(1).max(65535),
    code: z.string().min(1).max(256)
  })
  .strict()
export type QrPayload = z.infer<typeof QrPayloadSchema>

const PairAnswerSchema = z.object({ token: z.string().min(1).max(256) }).strict()

export function parseQr(text: string): QrPayload | null {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  const parsed = QrPayloadSchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

/** `ws://host:port/v1/remote`; cleartext on purpose: Tailscale's WireGuard encrypts the hop. */
export function socketUrl(host: string, port: number): string {
  return `ws://${host}:${port}${REMOTE_WS_PATH}`
}

export type PairResult =
  | { ok: true; token: string; url: string }
  /** `pair_code_invalid`: wrong, used or expired. `no_answer`: the desktop was not reachable. */
  | { ok: false; code: 'invalid_qr' | 'pair_code_invalid' | 'no_answer' | 'refused' }

export interface PairOptions {
  fetch?: typeof fetch
  deviceName: string
  timeoutMs?: number
}

export async function pair(qrText: string, options: PairOptions): Promise<PairResult> {
  const qr = parseQr(qrText)
  if (qr === null) return { ok: false, code: 'invalid_qr' }
  const doFetch = options.fetch ?? fetch
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 15_000)
  try {
    const res = await doFetch(`http://${qr.host}:${qr.port}${REMOTE_PAIR_PATH}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: qr.code, deviceName: options.deviceName }),
      signal: controller.signal
    })
    if (res.status === 401) return { ok: false, code: 'pair_code_invalid' }
    if (!res.ok) return { ok: false, code: 'refused' }
    const answer = PairAnswerSchema.safeParse(await res.json())
    if (!answer.success) return { ok: false, code: 'refused' }
    return { ok: true, token: answer.data.token, url: socketUrl(qr.host, qr.port) }
  } catch {
    return { ok: false, code: 'no_answer' }
  } finally {
    clearTimeout(timer)
  }
}
