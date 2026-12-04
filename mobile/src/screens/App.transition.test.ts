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
    expect(screenKey('revoked', page, { name: 'list' })).toBe('page:page')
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
    ['list', 'page:page', 'fade'],
    ['page:page', 'list', 'fade'],
    ['pairing', 'list', 'fade'],
    ['list', 'pairing', 'fade'],
    ['terminal:a', 'page:page', 'fade']
  ] as const)('%s to %s is %s', (prev, next, expected) => {
    expect(slideDirection(prev, next)).toBe(expected)
  })
})

describe('builders', () => {
  it('slides settle with the settle spring; a fade takes the exit time', () => {
    const fwd = screenEntering('forward') as { name: string; calls: [string, unknown[]][] }
    expect(fwd.name).toBe('SlideInRight')
    expect(fwd.calls).toContainEqual(['damping', [motion.springSettle.damping]])
    expect((screenEntering('back') as { name: string }).name).toBe('SlideInLeft')
    const fade = screenEntering('fade') as { name: string; calls: [string, unknown[]][] }
    expect([fade.name, fade.calls]).toEqual(['FadeIn', [['duration', [motion.exit]]]])
  })

  it('the leaving screen exits by its own key', () => {
    expect((screenExiting('list') as { name: string }).name).toBe('SlideOutLeft')
    expect((screenExiting('terminal:a') as { name: string }).name).toBe('SlideOutRight')
    expect((screenExiting('pairing') as { name: string }).name).toBe('FadeOut')
    expect((screenExiting('page:page') as { name: string }).name).toBe('FadeOut')
  })
})
