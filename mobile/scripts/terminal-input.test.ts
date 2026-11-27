import { describe, expect, it } from 'vitest'
import { diffInput, IME_KEY_CODE, takeKeyboardText } from './terminal-input.js'

const DEL = '\x7f'

describe('diffInput', () => {
  it('sends only the new characters when text is added at the end', () => {
    expect(diffInput('git sta', 'git status')).toBe('tus')
  })

  it('swaps a word picked from the suggestions without repeating the text before it', () => {
    expect(diffInput('please fix the helo', 'please fix the hello ')).toBe(`${DEL}lo `)
  })

  it('sends one DEL per removed character', () => {
    expect(diffInput('abc', 'a')).toBe(`${DEL}${DEL}`)
  })

  it('sends nothing when the text did not change', () => {
    expect(diffInput('same', 'same')).toBe('')
  })

  it('counts an emoji as one character and never cuts it in half', () => {
    expect(diffInput('hi 😀', 'hi 😃')).toBe(`${DEL}😃`)
  })
})

/** A stand-in for the page: a document that dispatches capture listeners, then the target's, then
 *  bubble listeners, as a browser does. */
function rig() {
  type Listener = (e: FakeEvent) => void
  const capture = new Map<string, Listener[]>()
  const bubble = new Map<string, Listener[]>()
  const target = new Map<string, Listener[]>()
  const textarea = { value: '' }
  class FakeEvent {
    stopped = false
    /** stopPropagation: later phases (the document's bubble listeners) never run. */
    halted = false
    defaultPrevented = false
    constructor(
      readonly type: string,
      readonly keyCode = 0
    ) {}
    readonly target = textarea
    stopImmediatePropagation(): void {
      this.stopped = true
    }
    stopPropagation(): void {
      this.halted = true
    }
    preventDefault(): void {
      this.defaultPrevented = true
    }
  }
  const doc = {
    addEventListener(type: string, fn: Listener, useCapture?: boolean) {
      const map = useCapture === true ? capture : bubble
      map.set(type, [...(map.get(type) ?? []), fn])
    }
  }
  const run = (list: Listener[] | undefined, e: FakeEvent): void => {
    for (const fn of list ?? []) if (!e.stopped) fn(e)
  }
  const dispatch = (e: FakeEvent): FakeEvent => {
    run(capture.get(e.type), e)
    if (!e.halted) run(target.get(e.type), e)
    if (!e.halted) run(bubble.get(e.type), e)
    return e
  }
  const sent: string[] = []
  const xtermSaw: string[] = []
  for (const type of ['input', 'compositionend', 'keydown', 'keypress']) {
    target.set(type, [(e) => xtermSaw.push(e.type)])
  }
  takeKeyboardText({ doc, textarea, send: (d: string) => sent.push(d) })
  return { textarea, sent, xtermSaw, dispatch, FakeEvent, target }
}

describe('takeKeyboardText', () => {
  it('sends the typed text once, and a picked suggestion only as its change', () => {
    const r = rig()
    r.textarea.value = 'fix the helo'
    r.dispatch(new r.FakeEvent('input'))
    r.textarea.value = 'fix the hello '
    r.dispatch(new r.FakeEvent('compositionend'))
    expect(r.sent).toEqual(['fix the helo', `${DEL}lo `])
  })

  it('keeps keyboard text and IME keys away from xterm', () => {
    const r = rig()
    r.textarea.value = 'a'
    r.dispatch(new r.FakeEvent('input'))
    r.dispatch(new r.FakeEvent('keydown', IME_KEY_CODE))
    expect(r.xtermSaw).toEqual([])
  })

  it('clears the line after a key xterm handled, so the next text is not diffed against it', () => {
    const r = rig()
    r.target.set('keydown', [(e) => (e.defaultPrevented = true)]) // xterm sends Enter itself
    r.textarea.value = 'ls'
    r.dispatch(new r.FakeEvent('input'))
    r.dispatch(new r.FakeEvent('keydown', 13))
    r.textarea.value = 'pwd'
    r.dispatch(new r.FakeEvent('input'))
    expect(r.sent).toEqual(['ls', 'pwd'])
  })

  // Gboard 18 sends Backspace as a real key (keyCode 8). xterm used to take it: it sent DEL but
  // cancelled the event, so the field kept its text and drifted from claude's line (device log).
  it('lets the field delete on Backspace and sends that one DEL through the diff', () => {
    const r = rig()
    r.textarea.value = 'abc'
    r.dispatch(new r.FakeEvent('input'))
    const key = r.dispatch(new r.FakeEvent('keydown', 8))
    expect(key.defaultPrevented).toBe(false) // the field deletes the character itself
    r.textarea.value = 'ab'
    r.dispatch(new r.FakeEvent('input'))
    expect(r.sent).toEqual(['abc', DEL])
    expect(r.xtermSaw).toEqual([])
  })

  it('sends DEL itself on Backspace in an empty field', () => {
    const r = rig()
    const key = r.dispatch(new r.FakeEvent('keydown', 8))
    expect(key.defaultPrevented).toBe(true)
    expect(r.sent).toEqual([DEL])
    expect(r.xtermSaw).toEqual([])
  })

  it('clears the line on a key xterm handles, even when xterm stops the event as it really does', () => {
    const r = rig()
    r.target.set('keydown', [
      (e) => {
        r.xtermSaw.push(e.type)
        e.preventDefault()
        e.stopPropagation()
      }
    ])
    r.textarea.value = 'ls'
    r.dispatch(new r.FakeEvent('input'))
    r.dispatch(new r.FakeEvent('keydown', 13))
    r.textarea.value = 'pwd'
    r.dispatch(new r.FakeEvent('input'))
    expect(r.sent).toEqual(['ls', 'pwd'])
    expect(r.xtermSaw).toEqual(['keydown'])
  })

  it('keeps keypress away from xterm, so a typed character is sent once, by the diff', () => {
    const r = rig()
    r.dispatch(new r.FakeEvent('keypress', 97))
    expect(r.xtermSaw).toEqual([])
  })
})
