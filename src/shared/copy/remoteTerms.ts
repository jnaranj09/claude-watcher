// The words of the phone remote (spec 2026-11-25-android-remote-design.md `## Copy`). Shared by the
// desktop renderer (re-exported from `renderer/src/copy/terms.ts`) and the phone app, so a thing
// has one name on both screens. Only zod and type-only xterm may be imported under `src/shared/`.

export const REMOTE_TERMS = {
  /** The phone alert's body, the board column's own word (`StatusDot/statusLabel.ts`). With the
   *  pending tool's name: `Needs you: Bash`. Nothing more: the lock screen hides the body anyway. */
  alertBody: (toolName?: string): string =>
    toolName !== undefined && toolName !== '' ? `Needs you: ${toolName}` : 'Needs you',
  /** The desktop's pane while the phone holds the pty's size: the line above the narrow view. */
  sizedForPhone: 'Sized for phone',
  /** The Settings category. */
  label: 'Phone',
  /** The on/off switch: the only operator word for it. */
  access: 'Phone access',
  /** The button that shows the QR code. */
  pair: 'Pair a phone',
  /** The countdown under the QR code. */
  codeExpires: (seconds: number): string => `Code expires in ${seconds} s`,
  /** The paired device's line, and its absence. */
  paired: (name: string): string => `Paired: ${name}`,
  noPhone: 'No phone paired',
  /** The device's last contact (`<time>` is a relative or clock time). Not `Regenerate`: that
   *  makes a new API token. */
  lastContact: (time: string): string => `Last contact ${time}`,
  revoke: 'Revoke',
  confirmRevoke: 'Confirm revoke',
  /** Results of the Phone panel's actions (the dialog's one toast). */
  saveFailed: 'Could not save Phone access.',
  pairFailed: 'Could not start pairing.',
  revokeFailed: 'Could not revoke the phone.',
  /** The QR picture's accessible name. */
  qrLabel: 'Pairing code for the phone app'
} as const
