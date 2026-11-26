// Claim a scanned pairing code and keep the token. Every way it can fail ends in one line for the
// screen to show (the action-feedback rule): the pairing failures, and a token the Keystore refuses
// to store (nothing of the error is shown or logged: it could carry the token).
import { WORDS } from '../copy'
import type { PairResult } from '../connection/pairing'
import type { StoredPairing } from '../connection/tokenStore'
import { pairMessage } from './pairMessage'

export interface PairFlowDeps {
  deviceName: string
  pair: (qrText: string, options: { deviceName: string }) => Promise<PairResult>
  save: (pairing: StoredPairing) => Promise<void>
}

export type PairFlowResult =
  | { ok: true; url: string; token: string }
  | { ok: false; message: string }

export async function completePairing(qrText: string, deps: PairFlowDeps): Promise<PairFlowResult> {
  const result = await deps.pair(qrText, { deviceName: deps.deviceName })
  if (!result.ok) return { ok: false, message: pairMessage(result.code) }
  try {
    await deps.save({ url: result.url, token: result.token })
  } catch {
    return { ok: false, message: WORDS.actionFailed }
  }
  return { ok: true, url: result.url, token: result.token }
}
