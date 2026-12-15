// F8 — the two lookups that tie a template's prompt link to the shortcuts store and back. Each store
// is built at a different point of app startup, so each lookup reads the other store LIVE through a
// getter (the late-binding style of `ruleRefCount` in `src/main/index.ts`). Moved out of index.ts so
// a main-unit test and invariant I1 run the same wiring the app runs.
import type { Shortcut } from '../../shared/schemas/shortcut'
import type { Template } from '../../shared/schemas/template'
import type { ShortcutsStore } from './shortcuts'
import type { TemplatesStore } from './templates'

export interface PromptLinkLookups {
  /** The templates store's `shortcutLookup`: the shortcut a link names, or null (none or no store). */
  shortcutLookup: (id: string) => Shortcut | null
  /** The shortcuts store's `templatesUsing`: every template whose link names `id` ([] with no store). */
  templatesUsing: (id: string) => Template[]
}

export function promptLinkLookups(stores: {
  templates: () => Pick<TemplatesStore, 'list'> | null
  shortcuts: () => Pick<ShortcutsStore, 'get'> | null
}): PromptLinkLookups {
  return {
    shortcutLookup: (id) => stores.shortcuts()?.get(id) ?? null,
    templatesUsing: (id) =>
      stores
        .templates()
        ?.list()
        .filter((t) => t.promptShortcutId === id) ?? []
  }
}
