import { describe, expect, it } from 'vitest'
import { applyModifiers, EXTRA_KEYS, NO_MODIFIERS, repeatDelayMs, toggleModifier } from './keys'

describe('applyModifiers', () => {
  it('passes a chunk through with no modifier', () => {
    expect(applyModifiers('a', NO_MODIFIERS)).toBe('a')
  })

  it('turns Ctrl + a letter into its control code', () => {
    expect(applyModifiers('c', { ctrl: true, alt: false })).toBe('\x03')
    expect(applyModifiers('D', { ctrl: true, alt: false })).toBe('\x04')
    expect(applyModifiers('[', { ctrl: true, alt: false })).toBe('\x1b')
  })

  it('leaves a chunk Ctrl cannot change alone', () => {
    expect(applyModifiers('1', { ctrl: true, alt: false })).toBe('1')
    expect(applyModifiers('\x1b[A', { ctrl: true, alt: false })).toBe('\x1b[1;5A')
  })

  it('sends the xterm Ctrl form for arrows, Home and End', () => {
    const ctrl = { ctrl: true, alt: false }
    expect(applyModifiers('\x1b[D', ctrl)).toBe('\x1b[1;5D')
    expect(applyModifiers('\x1b[C', ctrl)).toBe('\x1b[1;5C')
    expect(applyModifiers('\x1b[H', ctrl)).toBe('\x1b[1;5H')
    expect(applyModifiers('\x1b[F', ctrl)).toBe('\x1b[1;5F')
    expect(applyModifiers('\x1b[D', { ctrl: true, alt: true })).toBe('\x1b\x1b[1;5D')
  })

  it('prefixes ESC for Alt, also on a sequence', () => {
    expect(applyModifiers('b', { ctrl: false, alt: true })).toBe('\x1bb')
    expect(applyModifiers('\x1b[D', { ctrl: false, alt: true })).toBe('\x1b\x1b[D')
  })

  it('combines Ctrl and Alt', () => {
    expect(applyModifiers('c', { ctrl: true, alt: true })).toBe('\x1b\x03')
  })
})

describe('toggleModifier', () => {
  it('latches and releases one modifier without touching the other', () => {
    const on = toggleModifier(NO_MODIFIERS, 'ctrl')
    expect(on).toEqual({ ctrl: true, alt: false })
    expect(toggleModifier(on, 'ctrl')).toEqual(NO_MODIFIERS)
  })
})

describe('EXTRA_KEYS', () => {
  it('is the spec row: Esc, Tab, Ctrl, Alt, the arrows, Home, End, /, | and ~', () => {
    expect(EXTRA_KEYS.map((k) => k.label)).toEqual([
      'Esc',
      'Tab',
      'Ctrl',
      'Alt',
      '↑',
      '↓',
      '←',
      '→',
      'Home',
      'End',
      '/',
      '|',
      '~'
    ])
  })

  it('names every key for TalkBack', () => {
    expect(EXTRA_KEYS.every((k) => k.name.length > 0)).toBe(true)
  })
})

describe('EXTRA_KEYS repeat and Home/End', () => {
  it('only the arrows repeat', () => {
    expect(EXTRA_KEYS.filter((k) => k.repeats).map((k) => k.id)).toEqual([
      'up',
      'down',
      'left',
      'right'
    ])
  })

  it('Home and End send their sequences', () => {
    expect(EXTRA_KEYS.find((k) => k.id === 'home')?.sends).toBe('\x1b[H')
    expect(EXTRA_KEYS.find((k) => k.id === 'end')?.sends).toBe('\x1b[F')
  })
})

describe('repeatDelayMs', () => {
  it('waits 400 ms, then starts at 80 ms and speeds up by 2 ms a tick to 25 ms', () => {
    expect(repeatDelayMs(0)).toBe(400)
    expect(repeatDelayMs(1)).toBe(80)
    expect(repeatDelayMs(2)).toBe(78)
    expect(repeatDelayMs(28)).toBe(26)
    expect(repeatDelayMs(29)).toBe(25)
    expect(repeatDelayMs(500)).toBe(25)
  })
})
