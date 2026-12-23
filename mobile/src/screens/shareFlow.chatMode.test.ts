// A shared upload lands in the compose box, which Chat covers: `Upload to <session>` opens that
// terminal in Terminal mode, so the progress, a failure and the waiting path can be seen.
import { beforeEach, describe, expect, it } from 'vitest'
import { useComposeStore } from './composeModel'
import { useNavStore } from './navStore'
import { uploadShared } from './shareFlow'

const files = [{ uri: 'file:///c/1-f.pdf', name: 'f.pdf', size: 1, mime: 'application/pdf' }]
const upload = () => Promise.resolve({ ok: true as const, path: '/up/f.pdf' })

beforeEach(() => {
  useComposeStore.setState({ boxes: {} })
  useNavStore.setState({ route: { name: 'list' }, modes: {} })
})

describe('uploadShared and the terminal mode', () => {
  it.each(['never set', 'left in Chat'])('a terminal %s opens in Terminal', async (was) => {
    if (was === 'left in Chat') useNavStore.getState().setMode('t-a', 'chat')
    const done = uploadShared('t-a', files, upload)
    expect(useNavStore.getState().route).toEqual({ name: 'terminal', terminalId: 't-a' })
    expect(useNavStore.getState().modeFor('t-a')).toBe('terminal')
    await done
  })
})
