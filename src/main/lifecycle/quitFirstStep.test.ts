// The quit's first step (F18 final review F5): the scripted-send core is disposed before memory's
// extractor quits, and a dispose that throws is logged by code and still lets the extractor quit.
import { describe, expect, it } from 'vitest'
import { quitFirstStep } from './quitFirstStep'

describe('quitFirstStep', () => {
  it('disposes the send core before the extractor quits', () => {
    const order: string[] = []
    quitFirstStep({
      disposeSend: () => order.push('send'),
      extractorQuit: () => order.push('extractor'),
      log: (line) => order.push(line)
    })
    expect(order).toEqual(['send', 'extractor'])
  })

  it('a throwing dispose logs code=send_dispose_failed and the extractor still quits', () => {
    const seen: string[] = []
    quitFirstStep({
      disposeSend: () => {
        throw new Error('dispose broke')
      },
      extractorQuit: () => seen.push('extractor'),
      log: (line) => seen.push(line)
    })
    expect(seen).toEqual(['[claude-watcher][quit] code=send_dispose_failed', 'extractor'])
  })
})
