// Scripted sessions (ADR 0005, F18 Task 6): a form Save keeps `scripted` / `canSend` (the store
// builds rows field by field, so a missed field would drop them), and adds neither when off.
import { describe, expect, it } from 'vitest'
import { createTemplatesStore } from './templates'

const ROW = {
  name: 'orchestrated',
  cwd: '/w',
  model: null,
  permissionMode: null,
  effort: null,
  workspaceId: null,
  initialPrompt: null,
  promptShortcutId: null,
  params: []
}

describe('templates store: the scripted flags survive a Save', () => {
  it('both flags round-trip through save, get and list', () => {
    const store = createTemplatesStore()
    const { saved } = store.save({ ...ROW, scripted: true, canSend: true })
    expect(saved).toMatchObject({ scripted: true, canSend: true })
    expect(store.get(saved.id)).toMatchObject({ scripted: true, canSend: true })
  })

  it('an update without the flags turns them off (absent, not false)', () => {
    const store = createTemplatesStore()
    const { saved } = store.save({ ...ROW, scripted: true, canSend: true })
    const { saved: updated } = store.save({ ...ROW, id: saved.id })
    expect(updated).not.toHaveProperty('scripted')
    expect(updated).not.toHaveProperty('canSend')
  })
})
