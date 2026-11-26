// The words of the phone remote (spec 2026-11-25-android-remote-design.md `## Copy`). Shared by the
// desktop renderer (re-exported from `renderer/src/copy/terms.ts`) and the phone app, so a thing
// has one name on both screens. Only zod and type-only xterm may be imported under `src/shared/`.

/** The desktop's pane while the phone holds the pty's size: the line above the narrow view. */
export const REMOTE_TERMS = {
  sizedForPhone: 'Sized for phone'
} as const
