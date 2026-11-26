import { describe, expect, it } from 'vitest'
import { pairMessage } from './pairMessage'

describe('pairMessage', () => {
  it.each([
    ['invalid_qr', 'That is not a pairing code for this app.'],
    [
      'pair_code_invalid',
      'The code expired or was used. Choose Pair a phone again on the desktop.'
    ],
    ['no_answer', "Can't reach the desktop. It may be asleep, closed, or Phone access is off."],
    ['refused', 'The desktop refused the connection.']
  ] as const)('%s', (code, text) => {
    expect(pairMessage(code)).toBe(text)
  })
})
