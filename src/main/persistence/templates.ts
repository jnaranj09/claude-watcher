// Session templates — the main-owned store (single source of truth; the renderer holds a
// projection). Own file so a corrupt templates blob can never reset the operator's settings.
// NEVER log a template value (cwd, name, model) — codes only.
import { randomUUID } from 'node:crypto'
import {
  EMPTY_TEMPLATES_FILE,
  TEMPLATES_FILE_VERSION,
  TemplatesFileSchema,
  type Template,
  type TemplateSaveRequest,
  type TemplatesFile
} from '../../shared/schemas/template'
import type { TemplatesSaveResult } from '../../shared/ipc/contract'
import { inRuleScope } from '../../shared/rules/ruleRefs'
import { qualifiesForTemplate } from '../../shared/prompt/templatePrompt'
import type { Shortcut } from '../../shared/schemas/shortcut'
import {
  createInMemoryBlobStore,
  loadPersistedOrReset,
  type PersistedBlobStore,
  reportNowhere,
  storageCodeForLoad,
  type StorageReporter
} from './persistedBlob'
import { STORE_WRITE_FAILED } from '../../shared/schemas/storageHealth'
import { scriptedFlagsOf } from '../../shared/launch/scriptedFlags'

export type TemplatesBlobStore = PersistedBlobStore<TemplatesFile>

/** Error messages thrown across the IPC seam; the renderer maps them back to copy. */
export const TEMPLATE_ERROR = {
  nameTaken: 'template_name_taken',
  notFound: 'template_not_found',
  inUse: 'template_in_use',
  promptShortcutInvalid: 'prompt_shortcut_invalid'
} as const

/** One rule that references a template. Only its scope matters to the integrity check. */
export interface TemplateRuleRef {
  ruleWorkspaceId: string | null
}

export interface TemplatesStoreOptions {
  blobStore?: TemplatesBlobStore
  log?: (message: string) => void
  /** UX-06 / UX-07 — where a load problem or a background write failure is told (storageHealth.ts). */
  report?: StorageReporter
  newId?: () => string
  /** How many rules use a template (spec T-17). index.ts wires it to the rules store; the default
   *  says none, so this store works without rules. */
  ruleRefCount?: (templateId: string) => number
  /** The rules that reference a template (spec §1.4) — `save` refuses a scope change that would
   *  hide it from one of them. index.ts wires it to the rules store; the default says none. */
  ruleRefs?: (templateId: string) => TemplateRuleRef[]
  /** The shortcut a template's prompt link names (F8). index.ts wires it to the shortcuts store;
   *  the default finds none, so a link is refused. */
  shortcutLookup?: (id: string) => Shortcut | null
}

export interface TemplatesStore {
  /** Sorted by name, case-insensitive. */
  list(): Template[]
  get(id: string): Template | null
  /** No id ⇒ create; id ⇒ update. Throws TEMPLATE_ERROR.notFound / nameTaken / promptShortcutInvalid / inUse. Trusts its
   *  typed input — the IPC handler (templatesIpc.ts) is the parse boundary. */
  save(input: TemplateSaveRequest): TemplatesSaveResult
  /** Unknown id is a no-op (idempotent). Throws TEMPLATE_ERROR.inUse while a rule uses it. */
  remove(id: string): Template[]
  /** Favorites — pin or unpin one row. Throws TEMPLATE_ERROR.notFound; a refused write is
   *  undone and throws STORE_WRITE_FAILED (commit). Trusts its typed input (templatesIpc.ts). */
  setFavorite(id: string, favorite: boolean): Template[]
  /** Workspaces — delete every template scoped to `workspaceId`. Returns how many were removed.
   *  Called ONLY by the workspaces store's cascade, after a delete was allowed. Global rows
   *  (`workspaceId === null`) are never touched. */
  removeByWorkspace(workspaceId: string): number
}

const LOG_PREFIX = '[claude-watcher][templates]'

export function createTemplatesStore(options: TemplatesStoreOptions = {}): TemplatesStore {
  const blobStore = options.blobStore ?? createInMemoryBlobStore<TemplatesFile>()
  const log = options.log ?? ((message: string): void => console.warn(message))
  const report = options.report ?? reportNowhere
  const newId = options.newId ?? randomUUID
  const ruleRefCount = options.ruleRefCount ?? ((): number => 0)
  const ruleRefs = options.ruleRefs ?? ((): TemplateRuleRef[] => [])
  const shortcutLookup = options.shortcutLookup ?? ((): Shortcut | null => null)
  const byId = new Map<string, Template>()

  const loaded = loadPersistedOrReset<TemplatesFile>({
    blobStore,
    parse: (raw) => TemplatesFileSchema.parse(raw),
    fallback: () => EMPTY_TEMPLATES_FILE,
    onProblem: (code) => {
      log(`${LOG_PREFIX} code=templates_${code}`)
      report(storageCodeForLoad(code))
    }
  })
  for (const template of loaded.templates) byId.set(template.id, template)
  persistOrReport()

  function persist(): boolean {
    try {
      blobStore.write({ version: TEMPLATES_FILE_VERSION, templates: list() })
      return true
    } catch {
      log(`${LOG_PREFIX} code=templates_write_failed`)
      return false
    }
  }

  /** A dialog's Save / Delete (UX-06): undo the change and throw when the file write fails, so
   *  the dialog never says "saved" about a row the next start will not have. */
  function commit(undo: () => void): void {
    if (persist()) return
    undo()
    throw new Error(STORE_WRITE_FAILED)
  }

  /** Every other write: the change holds for this run, and storage health says it was not kept. */
  function persistOrReport(): void {
    if (!persist()) report('write_failed')
  }

  function list(): Template[] {
    return [...byId.values()].sort(byName)
  }

  function get(id: string): Template | null {
    return byId.get(id) ?? null
  }

  function save(input: TemplateSaveRequest): TemplatesSaveResult {
    if (input.id !== undefined && !byId.has(input.id)) throw new Error(TEMPLATE_ERROR.notFound)
    const id = input.id ?? newId()
    if (isNameTaken(input.name, id)) throw new Error(TEMPLATE_ERROR.nameTaken)
    // F8 — a prompt link must name a shortcut that fits this template's scope.
    if (!linkFits(input.promptShortcutId, input.workspaceId)) {
      throw new Error(TEMPLATE_ERROR.promptShortcutInvalid)
    }
    // §1.4 — a scope change must never hide the template from a rule that uses it (T-11, T-17).
    if (ruleRefs(id).some((ref) => !inRuleScope(ref.ruleWorkspaceId, input.workspaceId))) {
      throw new Error(TEMPLATE_ERROR.inUse)
    }
    const previous = byId.get(id)
    const saved: Template = {
      id,
      name: input.name,
      cwd: input.cwd,
      model: input.model,
      permissionMode: input.permissionMode,
      effort: input.effort,
      workspaceId: input.workspaceId,
      initialPrompt: input.initialPrompt,
      params: input.params,
      promptShortcutId: input.promptShortcutId,
      // Scripted sessions (ADR 0005): kept only when on; a Save without them turns them off.
      ...scriptedFlagsOf(input),
      // Not in the save arg: a form Save keeps the pin; only setFavorite changes it.
      favorite: previous?.favorite ?? false
    }
    byId.set(id, saved)
    commit(() => (previous === undefined ? byId.delete(id) : byId.set(id, previous)))
    return { saved, templates: list() }
  }

  /** No link fits trivially; a link needs a shortcut that qualifies for the template's scope. */
  function linkFits(shortcutId: string | null, workspaceId: string | null): boolean {
    if (shortcutId === null) return true
    const linked = shortcutLookup(shortcutId)
    return linked !== null && qualifiesForTemplate(linked, workspaceId).ok
  }

  function remove(id: string): Template[] {
    if (!byId.has(id)) return list()
    // T-17 — a rule never silently loses the template it points at.
    if (ruleRefCount(id) > 0) throw new Error(TEMPLATE_ERROR.inUse)
    const previous = byId.get(id)
    byId.delete(id)
    commit(() => previous !== undefined && byId.set(id, previous))
    return list()
  }

  function setFavorite(id: string, favorite: boolean): Template[] {
    const previous = byId.get(id)
    if (previous === undefined) throw new Error(TEMPLATE_ERROR.notFound)
    byId.set(id, { ...previous, favorite })
    commit(() => byId.set(id, previous))
    return list()
  }

  function removeByWorkspace(workspaceId: string): number {
    let removed = 0
    for (const [id, template] of byId) {
      if (template.workspaceId === workspaceId) {
        byId.delete(id)
        removed += 1
      }
    }
    if (removed > 0) persistOrReport()
    return removed
  }

  function isNameTaken(name: string, ownId: string): boolean {
    const key = nameKey(name)
    for (const other of byId.values()) {
      if (other.id !== ownId && nameKey(other.name) === key) return true
    }
    return false
  }

  return { list, get, save, setFavorite, remove, removeByWorkspace }
}

function nameKey(name: string): string {
  return name.trim().toLocaleLowerCase()
}

function byName(a: Template, b: Template): number {
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
}
