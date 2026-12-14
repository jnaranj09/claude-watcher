import { describe, it, expect, vi } from 'vitest'
import { CH } from '../../shared/ipc/contract'
import { PastSessionsChangedSchema } from '../../shared/schemas/pastSession'
import { sendPastSessionsChanged } from './sendPastSessionsChanged'

/** A window stand-in: only the two members the sender reads. */
function windowContents(destroyed: boolean): {
  wc: Electron.WebContents
  send: ReturnType<typeof vi.fn>
} {
  const send = vi.fn()
  const wc = { isDestroyed: () => destroyed, send } as unknown as Electron.WebContents
  return { wc, send }
}

describe('sendPastSessionsChanged', () => {
  it('sends an empty payload that passes its schema on past-sessions:changed', () => {
    const live = windowContents(false)
    sendPastSessionsChanged(live.wc)
    expect(live.send).toHaveBeenCalledWith(CH.pastSessionsChanged, {})
    expect(PastSessionsChangedSchema.safeParse(live.send.mock.calls[0]?.[1]).success).toBe(true)
  })

  it('a destroyed window gets nothing', () => {
    const gone = windowContents(true)
    sendPastSessionsChanged(gone.wc)
    expect(gone.send).not.toHaveBeenCalled()
  })
})
