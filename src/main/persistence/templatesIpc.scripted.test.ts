// Scripted sessions (ADR 0005, F18 Task 9): the `templates:save` IPC handler (the untrusted
// boundary the form's Save crosses) keeps both flags through save → list, and refuses `false`:
// absent is the only "off" form, so a renderer that sent `false` is a bug, not an "off".
import { describe, expect, it } from 'vitest'
import { createTemplatesStore } from './templates'
import { createTemplatesIpcHandlers } from './templatesIpc'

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

describe('templates IPC: the scripted flags', () => {
  it('a save with both on comes back on, and a reload (list) still has them', () => {
    const h = createTemplatesIpcHandlers(createTemplatesStore({ newId: () => 'id-1' }))
    const { saved } = h.save({ ...ROW, scripted: true, canSend: true })
    expect(saved).toMatchObject({ scripted: true, canSend: true })
    expect(h.list()).toEqual([
      expect.objectContaining({ id: 'id-1', scripted: true, canSend: true })
    ])
  })

  it.each([
    ['scripted', { scripted: false }],
    ['canSend', { canSend: false }]
  ])('a save with %s: false is refused and stores nothing', (_name, flag) => {
    const h = createTemplatesIpcHandlers(createTemplatesStore())
    expect(() => h.save({ ...ROW, ...flag })).toThrow()
    expect(h.list()).toEqual([])
  })
})
