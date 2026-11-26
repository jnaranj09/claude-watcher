// The phone's Allow and Deny keys (src/shared/remote/keys.ts), re-exported by approvalKey.ts. They
// must be keys main already understands, or a phone tap would not move the card the way a desktop
// keypress does.
import { describe, it, expect } from 'vitest'
import { ALLOW_KEY, DENY_KEY, approvalStatusChange } from './approvalKey'
import { isInterruptKey } from './interruptKey'
import * as shared from '../../shared/remote/keys'

describe('Allow and Deny keys', () => {
  it('approvalKey re-exports the shared values', () => {
    expect(ALLOW_KEY).toBe(shared.ALLOW_KEY)
    expect(DENY_KEY).toBe(shared.DENY_KEY)
    expect(ALLOW_KEY).toBe('1')
    expect(DENY_KEY).toBe('\x1b')
  })

  it('Allow answers an open permission prompt, as a desktop `1` does', () => {
    expect(approvalStatusChange('NeedsPermission', ALLOW_KEY)).toEqual({
      kind: 'status',
      status: 'Working',
      fromKey: true
    })
    expect(approvalStatusChange('Working', ALLOW_KEY)).toBeNull()
  })

  it('Deny is Escape: the interrupt path, not an approval', () => {
    expect(isInterruptKey(DENY_KEY)).toBe(true)
    expect(approvalStatusChange('NeedsPermission', DENY_KEY)).toBeNull()
  })
})
