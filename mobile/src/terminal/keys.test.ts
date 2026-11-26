import { describe, expect, it } from 'vitest'
import { applyModifiers, EXTRA_KEYS, NO_MODIFIERS, toggleModifier } from './keys'

describe('applyModifiers', () => {
  it('passes a chunk through with no modifier', () => {
    expect(applyModifiers('a', NO_MODIFIERS)).toBe('a')
  })

  it('turns Ctrl + a letter into its control code', () => {
    expect(applyModifiers('c', { ctrl: true, alt: false })).toBe('\x03')
    expect(applyModifiers('D', { ctrl: true, alt: false })).toBe('\x04')
    expect(applyModifiers('[', { ctrl: true, alt: false })).toBe('\x1b')
  })

  it('leaves a chunk Ctrl cannot change, and a multi-character chunk, alone', () => {
    expect(applyModifiers('1', { ctrl: true, alt: false })).toBe('1')
    expect(applyModifiers('\x1b[A', { ctrl: true, alt: false })).toBe('\x1b[A')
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
  it('is the spec row: Esc, Tab, Ctrl, Alt, the arrows, /, | and ~', () => {
    expect(EXTRA_KEYS.map((k) => k.label)).toEqual([
      'Esc',
      'Tab',
      'Ctrl',
      'Alt',
      '↑',
      '↓',
      '←',
      '→',
      '/',
      '|',
      '~'
    ])
  })

  it('names every key for TalkBack', () => {
    expect(EXTRA_KEYS.every((k) => k.name.length > 0)).toBe(true)
  })
})
