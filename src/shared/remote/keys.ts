// The keys the phone's Allow and Deny buttons send to a permission prompt (spec 2026-11-25 §1,
// Goal 1). One definition for main (`pty/approvalKey.ts` re-exports them) and the phone app.
//
// UNPROBED: that `1` chooses `Yes` on a two-option and on a three-option prompt, and that Escape
// declines, is still to be confirmed with the real claude (spec Open Questions). Until then these
// two values are a working assumption, not a measured fact.

/** `1` chooses the first option, `Yes`. */
export const ALLOW_KEY = '1'
/** Escape declines the prompt. */
export const DENY_KEY = '\x1b'
