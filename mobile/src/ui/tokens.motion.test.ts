import { describe, expect, it } from 'vitest'
import { RPC_TIMEOUT_MS } from '../connection/constants'
import { motion } from './tokens'

describe('motion tokens', () => {
  it('pins the springs', () => {
    expect(motion.spring).toEqual({ damping: 14, stiffness: 180, mass: 1 })
    expect(motion.springSnappy).toEqual({ damping: 18, stiffness: 320, mass: 0.8 })
    expect(motion.springSettle).toEqual({
      damping: 26,
      stiffness: 220,
      mass: 1,
      overshootClamping: true
    })
  })

  it('pins the timings, scales and pull distances', () => {
    expect(motion.stagger).toBe(40)
    expect(motion.staggerCap).toBe(8)
    expect(motion.exit).toBe(180)
    expect(motion.pressScale).toBe(0.96)
    expect(motion.popScale).toBe(1.03)
    expect(motion.pullArm).toBe(72)
    expect(motion.pullMax).toBe(120)
    expect(motion.spin).toBe(900)
    expect(motion.pullTurn).toBe(180)
    expect(motion.refreshingArc).toBe(0.75)
    expect(motion.dialogFromScale).toBe(0.92)
    expect(motion.dialogLeaveScale).toBe(0.96)
    expect(motion.refreshMin).toBe(900)
    expect(motion.dotCycle).toBe(1200)
    expect(motion.dotRise).toBe(6)
    expect(motion.dotStagger).toBe(150)
    expect(motion.dotLow).toBe(0.5)
  })

  it('waits for a resync as long as an rpc', () => {
    expect(motion.resyncTimeout).toBe(RPC_TIMEOUT_MS)
  })

  it('has no other keys', () => {
    expect(Object.keys(motion).sort()).toEqual(
      [
        'spring',
        'springSnappy',
        'springSettle',
        'stagger',
        'staggerCap',
        'exit',
        'pressScale',
        'popScale',
        'pullArm',
        'pullMax',
        'spin',
        'pullTurn',
        'refreshingArc',
        'dialogFromScale',
        'dialogLeaveScale',
        'refreshMin',
        'resyncTimeout',
        'dotCycle',
        'dotRise',
        'dotStagger',
        'dotLow'
      ].sort()
    )
  })
})
