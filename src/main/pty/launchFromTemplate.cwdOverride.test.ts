// Spec 2026-11-25 §8: `resolveTemplateLaunch` takes an optional `cwdOverride` (the phone's folder);
// without it, it behaves as before.
import { describe, it, expect } from 'vitest'
import { createTemplatesStore } from '../persistence/templates'
import { resolveTemplateLaunch } from './launchFromTemplate'

function storeWith(): ReturnType<typeof createTemplatesStore> {
  const store = createTemplatesStore({ newId: () => 'tpl-1' })
  store.save({
    name: 'api',
    cwd: '/home/op/api',
    model: null,
    permissionMode: null,
    effort: null,
    workspaceId: null,
    promptShortcutId: null,
    initialPrompt: null,
    params: []
  })
  return store
}

describe('resolveTemplateLaunch cwdOverride', () => {
  it('uses the override folder instead of the template folder', () => {
    const req = resolveTemplateLaunch(
      storeWith(),
      { templateId: 'tpl-1', name: 'x' },
      '/work/other'
    )
    expect(req.cwd).toBe('/work/other')
    expect(req.templateId).toBe('tpl-1')
  })
  it('without it the template folder is used', () => {
    expect(resolveTemplateLaunch(storeWith(), { templateId: 'tpl-1', name: 'x' }).cwd).toBe(
      '/home/op/api'
    )
  })
})
