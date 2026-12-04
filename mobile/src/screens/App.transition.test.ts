// Screen transitions (phone-motion D7/D10): the key a screen gets, the motion between two keys, and
// the builders each motion maps to.
import { describe, expect, it } from 'vitest'
import { motion } from '../ui/tokens'
import { connectionView } from './connectionNotice'
import { screenEntering, screenExiting, screenKey, slideDirection } from './transition'

const none = connectionView('connected', null, null, null)
const page = connectionView('revoked', null, null, null)

describe('screenKey', () => {
  it('names pairing, a connection page, and each route', () => {
    expect(screenKey('notPaired', none, { name: 'list' })).toBe('pairing')
    expect(screenKey('revoked', page, { name: 'list' })).toBe('page:revoked')
    expect(screenKey('connected', none, { name: 'list' })).toBe('list')
    expect(screenKey('connected', none, { name: 'past' })).toBe('past')
    expect(screenKey('connected', none, { name: 'terminal', terminalId: 't1' })).toBe('terminal:t1')
  })
})

describe('slideDirection', () => {
  it.each([
    ['list', 'terminal:a', 'forward'],
    ['list', 'past', 'forward'],
    ['list', 'share', 'forward'],
    ['terminal:a', 'list', 'back'],
    ['past', 'list', 'back'],
    ['share', 'list', 'back'],
    ['past', 'terminal:a', 'forward'],
    ['share', 'terminal:a', 'forward'],
    ['terminal:a', 'terminal:b', 'forward'],
    ['list', 'page:revoked', 'fade'],
    ['page:revoked', 'list', 'fade'],
    ['page:revoked', 'page:badAddress', 'fade'],
    ['pairing', 'list', 'fade'],
    ['list', 'pairing', 'fade'],
    ['terminal:a', 'page:revoked', 'fade']
  ] as const)('%s to %s is %s', (prev, next, expected) => {
    expect(slideDirection(prev, next)).toBe(expected)
  })
})

describe('builders', () => {
  type B = { name: string; calls: [string, unknown[]][] }
  it('slides settle with the settle spring, clamped; a fade takes the exit time', () => {
    const fwd = screenEntering('forward') as unknown as B
    expect(fwd.name).toBe('SlideInRight')
    expect(fwd.calls).toContainEqual(['damping', [motion.springSettle.damping]])
    expect(fwd.calls).toContainEqual(['overshootClamping', [1]])
    const back = screenEntering('back') as unknown as B
    expect(back.name).toBe('SlideInLeft')
    expect(back.calls).toContainEqual(['overshootClamping', [1]])
    const fade = screenEntering('fade') as unknown as B
    expect([fade.name, fade.calls]).toEqual(['FadeIn', [['duration', [motion.exit]]]])
  })

  it('every screen leaves with the same fade over the exit time', () => {
    const out = screenExiting as unknown as B
    expect([out.name, out.calls]).toEqual(['FadeOut', [['duration', [motion.exit]]]])
  })
})
