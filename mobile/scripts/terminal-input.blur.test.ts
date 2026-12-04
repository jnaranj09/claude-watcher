import { describe, expect, it } from 'vitest'
import { takeKeyboardText } from './terminal-input.js'

// Rotating the phone blurs the field, and xterm's blur handler empties it
// (`_handleTextAreaBlur`). The next key then saw 'hello' -> ' ' and sent five DELs: the typed text
// vanished from claude's line.
describe('takeKeyboardText on blur', () => {
  it('forgets the sent text when the field loses focus, so the next key never erases the line', () => {
    type Listener = (e: { type: string; target: unknown }) => void
    const capture = new Map<string, Listener[]>()
    const textarea = { value: '' }
    const doc = {
      addEventListener(type: string, fn: Listener, useCapture?: boolean) {
        if (useCapture === true) capture.set(type, [...(capture.get(type) ?? []), fn])
      }
    }
    const sent: string[] = []
    takeKeyboardText({ doc, textarea, send: (d: string) => sent.push(d) })
    const fire = (type: string): void => {
      for (const fn of capture.get(type) ?? [])
        fn({ type, target: textarea, stopImmediatePropagation() {} } as never)
    }

    textarea.value = 'hello'
    fire('input')
    fire('blur')
    textarea.value = '' // what xterm does after the capture listeners ran
    textarea.value = ' '
    fire('input')
    expect(sent).toEqual(['hello', ' '])
  })
})
