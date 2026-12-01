// The phone keyboard's text, turned into terminal bytes. Pure parts (tested in
// terminal-input.test.ts) and the one wiring function `terminal-page.js` calls.
//
// WHY THIS EXISTS: xterm reads the soft keyboard from its hidden textarea, which Android never
// clears. When Gboard swaps a word for a suggestion, xterm's own diff
// (`CompositionHelper._handleAnyTextareaChanges`: `newValue.replace(oldValue, '')`) finds no old
// text inside the new one and sends the WHOLE textarea again, so everything typed so far is
// repeated. Here the page keeps what it already sent and sends only the change: one DEL per
// character that left the end, then the new characters.

const DEL = '\x7f'

/** Android's keyCode while an IME owns the key: the text arrives as `input` events, not as a key. */
export const IME_KEY_CODE = 229

/** Code-point safe: never cut a surrogate pair in half (an emoji is one character to the shell). */
function commonPrefixLength(before, after) {
  const max = Math.min(before.length, after.length)
  let i = 0
  while (i < max && before[i] === after[i]) i++
  const code = before.charCodeAt(i - 1)
  if (i > 0 && i < max && code >= 0xd800 && code <= 0xdbff) i--
  return i
}

/** The bytes that turn `before` (already sent) into `after` (the textarea now): '' when equal. */
export function diffInput(before, after) {
  const keep = commonPrefixLength(before, after)
  const removed = Array.from(before.slice(keep)).length
  return DEL.repeat(removed) + after.slice(keep)
}

/** Backspace as a real key (Gboard 18 sends it so, not as an `input` edit). */
export const BACKSPACE_KEY_CODE = 8

/** The keyboard events xterm must never see: they are what made it send the textarea again.
 *  `keypress` too: xterm sends a typed character from it, and the diff already sends it. */
const IME_EVENTS = [
  'compositionstart',
  'compositionupdate',
  'compositionend',
  'beforeinput',
  'input',
  'keypress'
]

/**
 * Take the soft keyboard's text away from xterm. Listeners sit on `document` in the capture phase,
 * so they run before xterm's own listeners on the textarea and stop the event there.
 * - Text (`input`, composition): diffed against what was sent, then `send`.
 * - keyCode 229 keydown: stopped too, or xterm's composition helper diffs the textarea itself.
 * - Backspace (a real key): kept from xterm. With text in the field, the field deletes the
 *   character and the diff sends that one DEL, so the field stays equal to claude's line. In an
 *   empty field there is nothing to delete there, so DEL is sent here. (When xterm took it, it sent
 *   DEL but cancelled the event: the field kept its text and drifted from the line.)
 * - Any other key (Enter, Tab, a hardware key) goes to xterm, and the field is emptied first, so it
 *   only ever holds the current line. This runs here, before xterm, because xterm stops the events
 *   it handles: a listener after it never runs.
 * - Blur (rotating the phone, the keyboard closing): xterm empties the field, so what was sent is
 *   forgotten too. Otherwise the next key is diffed against the old text and erases claude's line.
 */
export function takeKeyboardText({ doc, textarea, send }) {
  let sent = ''
  const mine = (event) => event.target === textarea

  const sync = () => {
    const data = diffInput(sent, textarea.value)
    sent = textarea.value
    if (data !== '') send(data)
  }

  for (const type of IME_EVENTS) {
    doc.addEventListener(
      type,
      (event) => {
        if (!mine(event)) return
        event.stopImmediatePropagation()
        if (type === 'input' || type === 'compositionend') sync()
      },
      true
    )
  }
  // `blur` does not bubble: the capture phase on the document still sees it. Never stopped: xterm
  // needs it.
  doc.addEventListener(
    'blur',
    (event) => {
      if (mine(event)) sent = ''
    },
    true
  )
  doc.addEventListener(
    'keydown',
    (event) => {
      if (!mine(event)) return
      if (event.keyCode === IME_KEY_CODE) {
        event.stopImmediatePropagation()
        return
      }
      if (event.keyCode === BACKSPACE_KEY_CODE) {
        event.stopImmediatePropagation()
        if (textarea.value === '') {
          event.preventDefault()
          send(DEL)
        }
        return
      }
      textarea.value = ''
      sent = ''
    },
    true
  )
}
