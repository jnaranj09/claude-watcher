// Settings — the category rail (spec 2026-09-29 §3). The order IS the rail's order; the first one
// is where Settings opens. The category is transient view state and is never persisted.
import { MEMORY_TERMS, REMOTE_TERMS } from '../../copy/terms'

export type SettingsCategoryId =
  | 'notifications'
  | 'appearance'
  | 'terminal'
  | 'memory'
  | 'keyboard'
  | 'api'
  | 'phone'

export const SETTINGS_CATEGORIES: readonly { id: SettingsCategoryId; label: string }[] = [
  { id: 'notifications', label: 'Notifications' },
  { id: 'appearance', label: 'Appearance' },
  { id: 'terminal', label: 'Terminal' },
  { id: 'memory', label: MEMORY_TERMS.label },
  { id: 'keyboard', label: 'Keyboard' },
  { id: 'api', label: 'API' },
  { id: 'phone', label: REMOTE_TERMS.label }
]

export const FIRST_SETTINGS_CATEGORY: SettingsCategoryId = 'notifications'
