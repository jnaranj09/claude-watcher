// Story 2.4 — the versioned Zod settings adapter (the FIRST persistence shape).
//
// This is OUR shape, NOT c9watch's — so the fail-closed posture is the OPPOSITE of
// `src/shared/schemas/session.ts`: that adapter uses `.passthrough()` so c9watch
// ADDITIONS pass and only known-key malformations fail (drift-tolerant). Settings is
// a shape WE own end-to-end, so it does NOT `.passthrough()` — an unknown/malformed
// blob is treated as corrupt and FAILS CLOSED (the persisted-file boundary then backs
// up the bad file + starts fresh; the IPC-arg boundary throws a typed error). This is
// the deliberate difference from the c9watch additions-pass rule.
// [Source: src/shared/schemas/session.ts (schema-style precedent — note the difference);
//  .claude/rules/zod-boundaries.md (persisted-file = back up + start fresh; renderer→main
//  IPC arg = parse-and-throw-typed); architecture.md "versioned persistence"]
//
// NEVER-LOG-THE-VALUE (Critical Guardrail #6): a ZodError stringifies its INPUT. The
// settings blob carries operator preferences (not secrets today, but the rule is
// uniform) — callers that catch a parse failure log the error PATH + CODE only, never
// the value. The store + IPC handlers below follow this.

import { z } from 'zod'
import { ThemeIdSchema, DEFAULT_THEME_ID } from './theme'
import { WorkspaceIdSchema } from './workspace'

/** The current persisted-settings schema version. Bumping this is how a future
 *  migration is introduced (the store reads `version` and migrates older blobs).
 *  Versioning the shape NOW keeps additions (e.g. the Epic-4 window-bounds row)
 *  non-breaking. [architecture.md "versioned persistence"] */
export const SETTINGS_VERSION = 1 as const

/** Terminal font-size clamp (px). The control + persistence cover this range; values
 *  outside it FAIL CLOSED (corrupt → defaults on a file read; throw on an IPC set).
 *  Epic-3's embedded terminal will CONSUME this value (no terminal exists yet to
 *  preview it — F5). [DESIGN.md:208 — font-size is operator-controllable, not bound
 *  by the chrome type-ramp] */
export const TERMINAL_FONT_SIZE_MIN = 8
export const TERMINAL_FONT_SIZE_MAX = 32
/** Default terminal font-size (px) — a comfortable legible default (EXPERIENCE.md:135). */
export const DEFAULT_TERMINAL_FONT_SIZE = 14

/** Terminal line height (row spacing), as xterm's `lineHeight` multiplier. 1.0 is xterm's own
 *  default (the look before this setting existed). The Settings slider moves in steps of
 *  `TERMINAL_LINE_HEIGHT_STEP`; a stored value outside [MIN, MAX] fails closed like the font size. */
export const TERMINAL_LINE_HEIGHT_MIN = 1
export const TERMINAL_LINE_HEIGHT_MAX = 2
export const TERMINAL_LINE_HEIGHT_STEP = 0.1
export const DEFAULT_TERMINAL_LINE_HEIGHT = 1
const TerminalLineHeightSchema = z
  .number()
  .min(TERMINAL_LINE_HEIGHT_MIN)
  .max(TERMINAL_LINE_HEIGHT_MAX)

/** Attention reminders (spec 2026-09-10). How many times a session still blocked on a permission
 *  prompt or a question is re-notified after the first alert. 0 = off (no separate toggle). */
export const REMINDER_COUNT_MAX = 5
/** The first-reminder delays the Settings dropdown offers, in minutes. Every later gap doubles
 *  the one before (`src/shared/attention/reminderSchedule.ts`). A stored value outside this list
 *  fails closed, so the dropdown can never sit on a value it does not offer. */
export const REMINDER_FIRST_DELAY_OPTIONS = [1, 2, 5, 10, 15] as const
export type ReminderFirstDelayMinutes = (typeof REMINDER_FIRST_DELAY_OPTIONS)[number]
/** Defaults: 3 reminders, the first after 2 min → +2, +6, +14 min. */
export const DEFAULT_REMINDER_COUNT = 3
export const DEFAULT_REMINDER_FIRST_DELAY_MINUTES: ReminderFirstDelayMinutes = 2

const ReminderCountSchema = z.number().int().min(0).max(REMINDER_COUNT_MAX)
const ReminderFirstDelaySchema = z.literal(REMINDER_FIRST_DELAY_OPTIONS)

/** Shortcut expander — the letter of the ONE `Ctrl+Alt+<letter>` chord that opens the box.
 *  `X` by default: bash's emacs keymap binds twelve `\e\C-<letter>` sequences and X is not one
 *  of them, so the default shadows nothing in a plain shell. */
export const DEFAULT_EXPANDER_KEY = 'X'
const ExpanderKeySchema = z.string().regex(/^[A-Z]$/, { error: 'one upper-case letter' })

/** The chord string the terminal's key handler compares `chordFromEvent()` against. */
export function expanderChord(key: string): string {
  return `Ctrl+Alt+${key}`
}

/** Programmatic API — off by default; the listener binds 127.0.0.1:<apiPort>. */
export const DEFAULT_API_PORT = 9281
export const API_PORT_MIN = 1024
export const API_PORT_MAX = 65535
const ApiPortSchema = z.number().int().min(API_PORT_MIN).max(API_PORT_MAX)

/** Card shell pane (spec 2026-09-30) — the divider position as the SHELL's share of the frame.
 *  ONE value for every card; saved when a drag ends, never per pointer move. The 80 px per-side
 *  minimum is a renderer clamp (`terminal/shellPaneRatio.ts`); this band is what the file accepts. */
export const SHELL_PANE_RATIO_MIN = 0.15
export const SHELL_PANE_RATIO_MAX = 0.85
export const DEFAULT_SHELL_PANE_RATIO = 0.3
const ShellPaneRatioSchema = z.number().min(SHELL_PANE_RATIO_MIN).max(SHELL_PANE_RATIO_MAX)

/** Terminal colours (spec 2026-09-30): `theme` follows the applied theme's terminal palette;
 *  `dark` / `light` pick a built-in palette whatever the app theme is. */
export const TerminalSchemeSchema = z.enum(['theme', 'dark', 'light'])
export type TerminalScheme = z.infer<typeof TerminalSchemeSchema>
export const DEFAULT_TERMINAL_SCHEME: TerminalScheme = 'theme'

/** Which click opens the terminal's Copy/Paste menu. Plain right-click is the default; a
 *  modifier keeps the menu off a right-click claude's full-screen renderer (mouse support on)
 *  already uses to paste. xterm holds Shift-clicks back from the app on Linux/Windows. */
export const TerminalMenuTriggerSchema = z.enum([
  'right-click',
  'shift-right-click',
  'ctrl-right-click'
])
export type TerminalMenuTrigger = z.infer<typeof TerminalMenuTriggerSchema>
export const DEFAULT_TERMINAL_MENU_TRIGGER: TerminalMenuTrigger = 'right-click'

/** Claude Code's own auto memory in the sessions this app starts (owner, 2026-11-12): forced
 *  `off`, forced `on`, or `claude`: the app sets nothing, so the operator's Claude settings
 *  decide. Separate from `memoryEnabled`: the two memories work side by side (this app's keeps
 *  exact values and facts, claude's keeps how to work), so neither switch moves the other. */
export const ClaudeAutoMemorySchema = z.enum(['off', 'on', 'claude'])
export type ClaudeAutoMemory = z.infer<typeof ClaudeAutoMemorySchema>
export const DEFAULT_CLAUDE_AUTO_MEMORY: ClaudeAutoMemory = 'claude'

/** Saving memory from a session (memory phase 2): a live session saves at every Nth turn (`Stop`)
 *  since its last save point; 0 = Off (it saves only when it ends). A stored value outside this
 *  list fails closed. */
export const MEMORY_CHECKPOINT_OPTIONS = [0, 10, 15, 25] as const
export type MemoryCheckpoint = (typeof MEMORY_CHECKPOINT_OPTIONS)[number]
export const DEFAULT_MEMORY_CHECKPOINT: MemoryCheckpoint = 15
const MemoryCheckpointSchema = z.literal(MEMORY_CHECKPOINT_OPTIONS)
/** The model that reads a session to save memory from it. A test keeps this export on purpose. */
export const MemoryModelSchema = z.enum(['haiku', 'sonnet'])
export type MemoryModel = z.infer<typeof MemoryModelSchema>
export const DEFAULT_MEMORY_MODEL: MemoryModel = 'sonnet'

/**
 * The versioned settings shape (v1): `version` + `soundEnabled` + `terminalFontSize` +
 * `reminderCount` + `reminderFirstDelayMinutes` + `expanderKey` + `apiEnabled` + `apiPort` +
 * `themeId`.
 *
 * - `version` is a `z.literal(SETTINGS_VERSION)` — a blob carrying a DIFFERENT version
 *   fails THIS schema (the store treats that as a no-known-migration → corrupt → fresh).
 * - `soundEnabled` defaults to `true` (sound default ON — UX-DR26).
 * - `terminalFontSize` is an integer clamped to [MIN, MAX]; out-of-range FAILS CLOSED.
 * - `reminderCount` / `reminderFirstDelayMinutes` / `expanderKey` / `apiEnabled` / `apiPort`
 *   are ADDITIVE on the v1 shape: they `.default()` so a v1 blob written before they existed
 *   still parses (see below).
 *
 * NO `.passthrough()` (this is our shape — unknown keys are not silently kept). `.strict()`
 * is intentionally NOT used either: a future version may add fields, and the version gate
 * is the migration seam — but for v1 reads/writes we validate exactly these fields and
 * IGNORE nothing silently beyond what Zod's default object stripping does (unknown keys
 * are dropped, not failed; a MALFORMED known key fails closed, which is the load-bearing
 * guarantee for AC-6).
 */
/** Theme wallpapers (spec 2026-09-24): theme id → the operator's wallpaper pick for that theme.
 *  Bounded so a hand-edited file cannot grow it without limit; stale keys are kept on purpose. */
export const WALLPAPER_BY_THEME_MAX = 64
export const WallpaperByThemeSchema = z
  .record(ThemeIdSchema, ThemeIdSchema)
  .refine((m) => Object.keys(m).length <= WALLPAPER_BY_THEME_MAX, {
    error: 'too many wallpaper picks'
  })

/** Rail "Show all tags" (owner, 2026-10-15): remembered PER WORKSPACE. Workspace id → `true`;
 *  a missing key is off, so only the workspaces where it is on are stored. The renderer drops the
 *  ids of deleted workspaces on its next write; the bound stops a hand-edited file growing. */
export const SHOW_ALL_TAGS_MAX = 256
export const ShowAllTagsByWorkspaceSchema = z
  .record(WorkspaceIdSchema, z.literal(true))
  .refine((m) => Object.keys(m).length <= SHOW_ALL_TAGS_MAX, {
    error: 'too many show-all-tags workspaces'
  })

/** The main window's last size, restored at the next launch (owner, 2026-10-15). Size only: the
 *  window manager places the window. `width`/`height` are the NORMAL (unmaximized) bounds, so
 *  un-maximizing after a restore goes back to the size the operator picked. */
export const WINDOW_SIZE_MIN = 200
export const WINDOW_SIZE_MAX = 16384
const WindowSideSchema = z.number().int().min(WINDOW_SIZE_MIN).max(WINDOW_SIZE_MAX)
export const WindowSizeSchema = z.object({
  width: WindowSideSchema,
  height: WindowSideSchema,
  maximized: z.boolean()
})
export type WindowSize = z.infer<typeof WindowSizeSchema>

export const SettingsSchema = z.object({
  version: z.literal(SETTINGS_VERSION),
  soundEnabled: z.boolean(),
  terminalFontSize: z.number().int().min(TERMINAL_FONT_SIZE_MIN).max(TERMINAL_FONT_SIZE_MAX),
  // Attention reminders. `.default()` is LOAD-BEARING, not a convenience: a v1 file written
  // before these fields existed has no such keys, and without the default the WHOLE file would
  // fail closed → backup → start fresh (the operator's sound and font size lost). This is why
  // SETTINGS_VERSION stays 1.
  reminderCount: ReminderCountSchema.default(DEFAULT_REMINDER_COUNT),
  reminderFirstDelayMinutes: ReminderFirstDelaySchema.default(DEFAULT_REMINDER_FIRST_DELAY_MINUTES),
  // Shortcut expander. Same `.default()` reasoning as the reminder fields: additive on v1.
  expanderKey: ExpanderKeySchema.default(DEFAULT_EXPANDER_KEY),
  // Programmatic API. Same `.default()` reasoning again: additive on v1, so a file written
  // before the API existed still parses (off, on the default port) instead of failing closed.
  apiEnabled: z.boolean().default(false),
  apiPort: ApiPortSchema.default(DEFAULT_API_PORT),
  // Custom themes (spec 2026-09-20). Additive on v1 like the rows above. The folder id the
  // operator chose, or `default`. A stored value that is not an id fails closed (backup +
  // fresh), like every other field. A chosen theme that no longer LOADS is not a schema
  // matter: main falls back to Default and keeps this value (D-7).
  themeId: ThemeIdSchema.default(DEFAULT_THEME_ID),
  // Theme wallpapers (spec 2026-09-24). Additive on v1, same `.default()` reasoning as above.
  wallpaperByTheme: WallpaperByThemeSchema.default({}),
  // UX-13 — desktop popups (first alert + reminders) on/off. The sound is `soundEnabled`. Additive
  // on v1, same `.default()` reasoning as above: an older file keeps its popups on.
  notificationsEnabled: z.boolean().default(true),
  // Card shell pane. Additive on v1, same `.default()` reasoning as above.
  shellPaneRatio: ShellPaneRatioSchema.default(DEFAULT_SHELL_PANE_RATIO),
  // Terminal colours. Additive on v1, same `.default()` reasoning as above.
  terminalScheme: TerminalSchemeSchema.default(DEFAULT_TERMINAL_SCHEME),
  // Terminal Copy/Paste menu click. Additive on v1, same `.default()` reasoning as above.
  terminalMenuTrigger: TerminalMenuTriggerSchema.default(DEFAULT_TERMINAL_MENU_TRIGGER),
  // Terminal line height. Additive on v1, same `.default()` reasoning as above: an older file
  // keeps xterm's default row spacing.
  terminalLineHeight: TerminalLineHeightSchema.default(DEFAULT_TERMINAL_LINE_HEIGHT),
  // Include global (spec 2026-10-03 H): in a workspace view of Templates / Shortcuts / Tags /
  // Rules / Memory, also list the global rows. ONE remembered choice shared by every list that offers it.
  // Additive on v1, same `.default()` reasoning as above; on by default — "what applies to me here".
  includeGlobal: z.boolean().default(true),
  // Sessions rail collapsed to icons (owner, 2026-10-15). One value for every workspace: it is
  // layout, like `shellPaneRatio`. Additive on v1, same `.default()` reasoning as above.
  railCollapsed: z.boolean().default(false),
  // Rail "Show all tags", per workspace. Additive on v1, same `.default()` reasoning as above.
  showAllTagsByWorkspace: ShowAllTagsByWorkspaceSchema.default({}),
  // Main window size. Written by MAIN only (window/windowSize.ts); null = never saved, so the
  // window opens at its built-in size. Additive on v1, same `.default()` reasoning as above.
  windowSize: WindowSizeSchema.nullable().default(null),
  // Memory (spec 2026-11-11): the master switch — off means no memory tools, no injection, no
  // extraction. Additive on v1, same `.default()` reasoning as above: on for an older file.
  memoryEnabled: z.boolean().default(true),
  // Claude's own auto memory in launched sessions. Additive on v1, same `.default()` reasoning as
  // above: an older file leaves the choice to Claude.
  claudeAutoMemory: ClaudeAutoMemorySchema.default(DEFAULT_CLAUDE_AUTO_MEMORY),
  // Saving memory from sessions (memory phase 2): checkpoint turns, whether open work is saved
  // as Goals tasks, and the model. Additive on v1, same `.default()` reasoning as above.
  memoryCheckpoint: MemoryCheckpointSchema.default(DEFAULT_MEMORY_CHECKPOINT),
  memorySaveTasks: z.boolean().default(true),
  memoryModel: MemoryModelSchema.default(DEFAULT_MEMORY_MODEL),
  // Recall while a session runs (memory phase 3): the `watcher-memory` mod. Additive on v1 with a
  // default, so a file written before it loads with recall on.
  memoryRecallEnabled: z.boolean().default(true)
})

/** The settings type — INFERRED from the schema (one source of truth). */
export type Settings = z.infer<typeof SettingsSchema>

/**
 * A PARTIAL settings patch — the renderer→main `settings:set` payload. Every field is
 * optional EXCEPT it must NOT carry `version` (the version is owned by main; a renderer
 * cannot rewrite the schema version). A patch is parse-and-throw-typed at the IPC arg
 * boundary; the store then MERGES it onto the current settings and re-validates the
 * whole shape. An out-of-range `terminalFontSize` or a non-boolean `soundEnabled` here
 * FAILS CLOSED (throws) — untrusted cross-process input. [zod-boundaries.md IPC-arg row]
 */
export const SettingsPatchSchema = z
  .object({
    soundEnabled: z.boolean(),
    terminalFontSize: z.number().int().min(TERMINAL_FONT_SIZE_MIN).max(TERMINAL_FONT_SIZE_MAX),
    // NO `.default()` here, and never derive this schema from SettingsSchema: zod FILLS a
    // defaulted field inside a `.partial()` object, so a sound-only patch would silently reset
    // the reminder count to its default (verified on zod 4.4.3).
    reminderCount: ReminderCountSchema,
    reminderFirstDelayMinutes: ReminderFirstDelaySchema,
    expanderKey: ExpanderKeySchema,
    apiEnabled: z.boolean(),
    apiPort: ApiPortSchema,
    themeId: ThemeIdSchema,
    wallpaperByTheme: WallpaperByThemeSchema,
    notificationsEnabled: z.boolean(),
    shellPaneRatio: ShellPaneRatioSchema,
    terminalScheme: TerminalSchemeSchema,
    terminalMenuTrigger: TerminalMenuTriggerSchema,
    terminalLineHeight: TerminalLineHeightSchema,
    includeGlobal: z.boolean(),
    railCollapsed: z.boolean(),
    showAllTagsByWorkspace: ShowAllTagsByWorkspaceSchema,
    windowSize: WindowSizeSchema.nullable(),
    memoryEnabled: z.boolean(),
    claudeAutoMemory: ClaudeAutoMemorySchema,
    memoryCheckpoint: MemoryCheckpointSchema,
    memorySaveTasks: z.boolean(),
    memoryModel: MemoryModelSchema,
    memoryRecallEnabled: z.boolean()
  })
  .partial()

export type SettingsPatch = z.infer<typeof SettingsPatchSchema>

/**
 * The fresh-start default — used on first install AND on corrupt-read recovery (AC-6).
 * Sound default ON (UX-DR26); a comfortable terminal font-size (Epic-3 will consume it).
 */
export const DEFAULT_SETTINGS: Settings = {
  version: SETTINGS_VERSION,
  soundEnabled: true,
  terminalFontSize: DEFAULT_TERMINAL_FONT_SIZE,
  reminderCount: DEFAULT_REMINDER_COUNT,
  reminderFirstDelayMinutes: DEFAULT_REMINDER_FIRST_DELAY_MINUTES,
  expanderKey: DEFAULT_EXPANDER_KEY,
  apiEnabled: false,
  apiPort: DEFAULT_API_PORT,
  themeId: DEFAULT_THEME_ID,
  wallpaperByTheme: {},
  notificationsEnabled: true,
  shellPaneRatio: DEFAULT_SHELL_PANE_RATIO,
  terminalScheme: DEFAULT_TERMINAL_SCHEME,
  terminalMenuTrigger: DEFAULT_TERMINAL_MENU_TRIGGER,
  terminalLineHeight: DEFAULT_TERMINAL_LINE_HEIGHT,
  includeGlobal: true,
  railCollapsed: false,
  showAllTagsByWorkspace: {},
  windowSize: null,
  memoryEnabled: true,
  claudeAutoMemory: DEFAULT_CLAUDE_AUTO_MEMORY,
  memoryCheckpoint: DEFAULT_MEMORY_CHECKPOINT,
  memorySaveTasks: true,
  memoryModel: DEFAULT_MEMORY_MODEL,
  memoryRecallEnabled: true
}

/**
 * Parse an unknown blob into a validated `Settings`, or THROW a Zod error on invalid
 * input. Used by BOTH boundaries:
 *   - the persisted-file read (the store catches the throw → backs up + starts fresh);
 *   - the IPC `settings:set` arg path validates a PATCH (via `SettingsPatchSchema`),
 *     merges, then re-validates the full shape via THIS helper before persisting.
 * On invalid input the underlying Zod parse throws — callers handle/log by error PATH +
 * CODE only, NEVER the parsed value (Guardrail #6).
 */
export function parseSettings(raw: unknown): Settings {
  return SettingsSchema.parse(raw)
}
