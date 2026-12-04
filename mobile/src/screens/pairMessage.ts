// The line the pairing screen shows for each way a pairing can fail, in the Copy table's words.
import { WORDS } from '../copy'
import type { PairResult } from '../connection/pairing'

type Failure = Extract<PairResult, { ok: false }>['code']

export function pairMessage(code: Failure): string {
  switch (code) {
    case 'invalid_qr':
      return WORDS.invalidQr
    case 'pair_code_invalid':
      return WORDS.pairCodeInvalid
    case 'no_answer':
      return WORDS.noAnswer
    case 'refused':
      return WORDS.refused
  }
}
