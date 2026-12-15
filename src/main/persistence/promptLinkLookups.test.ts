// F8 — the late-bound lookups `src/main/index.ts` hands the templates and shortcuts stores.
import { describe, expect, it } from 'vitest'
import { createShortcutsStore, type ShortcutsStore } from './shortcuts'
import { createTemplatesStore, type TemplatesStore } from './templates'
import { promptLinkLookups } from './promptLinkLookups'

function templateInput(
  name: string,
  promptShortcutId: string | null
): Parameters<TemplatesStore['save']>[0] {
  return {
    name,
    cwd: '/w',
    model: null,
    permissionMode: null,
    effort: null,
    workspaceId: null,
    initialPrompt: null,
    params: [],
    promptShortcutId
  }
}

describe('promptLinkLookups', () => {
  it('with neither store built yet: no shortcut, no template uses one', () => {
    const lookups = promptLinkLookups({ templates: () => null, shortcuts: () => null })
    expect(lookups.shortcutLookup('s1')).toBeNull()
    expect(lookups.templatesUsing('s1')).toEqual([])
  })

  it('reads stores built after the lookups (late binding) and finds only the templates linked to that id', () => {
    let templates: TemplatesStore | null = null
    let shortcuts: ShortcutsStore | null = null
    const lookups = promptLinkLookups({ templates: () => templates, shortcuts: () => shortcuts })
    let next = 0
    shortcuts = createShortcutsStore({
      newId: () => `s${++next}`,
      templatesUsing: lookups.templatesUsing
    })
    templates = createTemplatesStore({
      newId: () => `t${++next}`,
      shortcutLookup: lookups.shortcutLookup
    })
    const a = shortcuts.save({
      name: 'A',
      alias: 'a',
      text: 'plain',
      params: [],
      workspaceId: null
    }).saved
    const b = shortcuts.save({
      name: 'B',
      alias: 'b',
      text: 'other',
      params: [],
      workspaceId: null
    }).saved

    const linked = templates.save(templateInput('linked', a.id)).saved
    templates.save(templateInput('other link', b.id))
    templates.save(templateInput('no link', null))

    expect(lookups.shortcutLookup(a.id)).toEqual(a)
    expect(lookups.shortcutLookup('gone')).toBeNull()
    expect(lookups.templatesUsing(a.id).map((t) => t.id)).toEqual([linked.id])
  })
})
