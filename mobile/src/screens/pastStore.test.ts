import { beforeEach, describe, expect, it } from 'vitest'
import { usePastStore } from './pastStore'

describe('pastStore', () => {
  beforeEach(() => usePastStore.setState({ changed: 0 }))

  it('every bump moves the counter, so a screen listing Past can re-list', () => {
    usePastStore.getState().bump()
    usePastStore.getState().bump()
    expect(usePastStore.getState().changed).toBe(2)
  })
})
