// The words of the phone remote (spec 2026-11-25-android-remote-design.md `## Copy`). Shared by the
// desktop renderer (re-exported from `renderer/src/copy/terms.ts`) and the phone app, so a thing
// has one name on both screens. Only zod and type-only xterm may be imported under `src/shared/`.
import { MIN_CLAUDE_VERSION, formatVersion } from '../launch/claudeVersion'
import { reminderWaitSuffix } from '../attention/reminderSchedule'

export const REMOTE_TERMS = {
  /** The phone alert's body, the board column's own word (`StatusDot/statusLabel.ts`). With the
   *  pending tool's name: `Needs you: Bash`. Nothing more: the lock screen hides the body anyway. */
  alertBody: (toolName?: string): string =>
    toolName !== undefined && toolName !== '' ? `Needs you: ${toolName}` : 'Needs you',
  /** A desktop reminder on the phone (spec 2026-12-15-phone-reminders-design.md): the first
   *  alert's body plus the desktop popup's wait words: `Needs you: Bash · waiting 6 min`. */
  reminderBody: (toolName: string | undefined, waitedMs: number): string =>
    REMOTE_TERMS.alertBody(toolName) + reminderWaitSuffix(waitedMs),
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
  qrLabel: 'Pairing code for the phone app',

  // ---- The phone app's own words (spec `## Copy`; step 8c). ---------------------------------------
  /** The seen action: the desktop's word. The words the desktop types by hand (`Delete`,
   *  `Archive`, `Rename`, `New session`, `Confirm delete`, `Workspaces`, ...) cannot live here:
   *  `copyTerms.guard.test.ts` keeps them out of this file, so the phone has them in
   *  `mobile/src/copy.ts` (`DESKTOP_WORDS`), checked against their desktop files. */
  markSeen: 'Mark seen',
  /** Allow and Deny send claude's own keys (`shared/remote/keys.ts`); the TalkBack labels say which. */
  allow: 'Allow',
  deny: 'Deny',
  allowLabel: 'Allow: send 1',
  denyLabel: 'Deny: send Escape',
  /** The launch sheet. */
  launch: 'Launch',
  template: 'Template',
  /** The chip that launches a plain claude in a folder, like the desktop's folder pick. */
  noTemplate: 'No template',
  recentFolders: 'Recent folders',
  typeAPath: 'Type a path',
  /** The connection states (spec §7; Goal 8). */
  noAnswer: "Can't reach the desktop. It may be asleep, closed, or Phone access is off.",
  refused: 'The desktop refused the connection.',
  connecting: 'Connecting…',
  lastKnownScreen: 'Last known screen',
  tryAgain: 'Try again',
  /** Connection feedback (device pass D3-D5): the pill, the banner card and the full page. A title
   *  and its detail are the shipped sentence split in two. */
  connected: 'Connected',
  lastTried: (time: string): string => `Last tried ${time}`,
  sessionsShowHere: 'Sessions show here when the desktop answers.',
  noAnswerTitle: "Can't reach the desktop",
  noAnswerDetail: 'It may be asleep, closed, or Phone access is off.',
  refusedTitle: 'The desktop refused the connection',
  refusedDetail: 'Check Phone access in desktop Settings → Phone.',
  badAddressTitle: "Can't open the desktop's address",
  revokedTitle: 'This device was removed',
  pairAgain: 'Pair again from the desktop.',
  /** A version mismatch: the phone app is the older side, or the phone cannot tell. */
  updateTitle: 'Update the phone app',
  updateDetail: "It must match the desktop's version.",
  /** A version mismatch where the desktop is the older side. */
  updateDesktopTitle: 'Update the desktop app',
  updateDesktopDetail: 'The phone app is newer than the desktop.',
  /** A saved file's row after the file was deleted from Downloads: it offers Download again. */
  fileRemoved: 'The file was removed from Downloads.',
  /** The session list. */
  moreActions: 'More actions',
  /** The workspace switcher's TalkBack name: the desktop's `Workspaces` word (passed in, it is
   *  typed by the desktop), the workspace on screen, and the top status in the OTHER workspaces,
   *  the one its corner dot shows. */
  switcherLabel: (
    workspaces: string,
    shown: string,
    elsewhere: 'needs' | 'working' | 'idle' | null
  ): string =>
    `${workspaces}: ${shown}` +
    (elsewhere === 'needs'
      ? ', something needs you in another workspace'
      : elsewhere === 'working'
        ? ', sessions working in another workspace'
        : elsewhere === 'idle'
          ? ', idle sessions in another workspace'
          : ''),
  /** A workspace sheet row read aloud, like the desktop switcher's rows: `Ops, 3 sessions,
   *  1 working, 1 needs you`. The working and needs-you parts are dropped at zero. */
  workspaceCounts: (name: string, total: number, working: number, needsYou: number): string =>
    `${name}, ${total} ${total === 1 ? 'session' : 'sessions'}` +
    (working > 0 ? `, ${working} working` : '') +
    (needsYou > 0 ? `, ${needsYou} ${needsYou === 1 ? 'needs' : 'need'} you` : ''),
  backToSessions: 'Back to Sessions',
  /** What the desktop shows a phone as until it is named (`Paired: Android phone`). */
  defaultDeviceName: 'Android phone',
  /** The page could not size the screen: no view is sent. */
  terminalUnavailable: 'Could not size the terminal.',
  /** Said after a card's text by TalkBack. */
  openTerminal: 'Open terminal',
  emptyColumn: 'No sessions here.',
  /** Pairing. */
  connectTitle: 'Connect to your desktop',
  pairIntro: 'Pairing gives this phone a key to your sessions. It is done once.',
  pairStep1: 'On the desktop, open Settings → Phone',
  pairStep2: 'Turn on Phone access',
  pairStep3: 'Choose Pair a phone, then scan the code',
  tailscaleNote:
    'The phone and the desktop talk only over your Tailscale network. Nothing goes through a cloud service.',
  scanTheCode: 'Scan the code',
  pairing: 'Pairing…',
  cameraDenied: 'Allow the camera to scan the pairing code.',
  invalidQr: 'That is not a pairing code for this app.',
  pairCodeInvalid: 'The code expired or was used. Choose Pair a phone again on the desktop.',
  /** How long a session has been in its column. */
  ageNow: 'Now',
  ageMinutes: (n: number): string => `${n} min`,
  ageHours: (n: number): string => `${n} h`,
  ageDays: (n: number): string => `${n} d`,
  /** Copy selected text: the phone's selection button and the desktop's terminal menu and API
   *  token button. */
  copy: 'Copy',
  /** Failure lines of the phone's actions. */
  actionFailed: 'Could not do that. Try again.',
  loadFailed: 'Could not load the list. Try again.',
  /** The pull indicator's line (spec 2026-12-04-phone-motion `## Copy`): Pulling, Armed,
   *  Refreshing. A failed refresh reuses `loadFailed` and `tryAgain`. */
  pullToRefresh: 'Pull to refresh',
  releaseToRefresh: 'Release to refresh',
  refreshing: 'Refreshing',

  // ---- File transfer (spec 2026-11-27-file-transfer `## Copy`). `Open` is the desktop's word and
  //  is NOT here: the phone takes it from `DESKTOP_WORDS` (`mobile/src/copy.ts`). ----------------
  /** The top-bar icon label and the sheet title; `Attach <n>` with the count. */
  attach: 'Attach',
  attachCount: (n: number): string => `Attach ${n}`,
  /** The attach sheet's rows. */
  allPhotos: 'All photos',
  camera: 'Camera',
  files: 'Files',
  /** The Files icon's label and the offers sheet's title. */
  filesFromClaude: 'Files from Claude',
  /** The compose box's hint while the session needs you. */
  answerClaudeFirst: 'Answer Claude first.',
  /** The offers sheet's row button, and what follows a download. */
  download: 'Download',
  savedToDownloads: 'Saved to Downloads',
  expired24h: 'Expired after 24 h',
  /** The attachment row's second line, and the progress text (`<sent> of <total> MB`). */
  uploading: 'Uploading…',
  uploaded: 'Uploaded.',
  uploadProgress: (sent: string, total: string): string => `${sent} of ${total} MB`,
  /** A file's size on the phone's rows (`12 KB`, `3.4 MB`); the caller formats the number. */
  sizeKb: (n: string): string => `${n} KB`,
  sizeMb: (n: string): string => `${n} MB`,
  /** The compose box's lock line. */
  pathStaysHere: 'The path stays here until you tap Send.',
  send: 'Send',
  /** The compose box's text field (its label and TalkBack name), as in mockup D. */
  message: 'Message',
  /** The share-sheet picker's title, and the share screen's button. */
  sendToWhichSession: 'Send to which session?',
  uploadTo: (session: string): string => `Upload to ${session}`,
  /** Failures. `fileGone` and `fileOpenFailed` are shared: the desktop toast and the phone's Open. */
  uploadFailed: 'Could not upload the file.',
  fileTooLarge: 'The file is too large (50 MB max).',
  downloadFailed: 'Could not download the file.',
  fileGone: 'That file no longer exists.',
  fileOpenFailed: 'Could not open the file.',
  sessionNotRunning: 'That session is no longer running.',
  desktopDiskFull: "The desktop's disk is full.",

  // ---- Past sessions (spec 2026-12-01-phone-past-sessions `## Copy`). The desktop's own sentences
  //  are in `DESKTOP_WORDS` (`mobile/src/copy.ts`), except the claude-version one, a template.
  //  `Search` is there too: the desktop types it by hand. The empty list under a search or filters is
  //  `NO_PAST_MATCH` (`filterTerms.ts`), shared. ----
  /** The desktop's refusal with `Forget it` (a desktop button) changed to its place. */
  pastTranscriptMissing:
    'Claude no longer has this conversation. Forget it on the desktop to remove it from the list',
  /** The desktop's `claude_version` refusal (`pastSessionsView.ts`), built from the same constants;
   *  `pastClaudeVersion.drift.test.ts` pins the pair. */
  pastClaudeVersion: (): string =>
    `Update claude to ${formatVersion(MIN_CLAUDE_VERSION)} or newer to open a past session`,

  // ---- Past filters (spec 2026-12-10 phone tags `## Copy`). The type words, presets, pills, day
  //  hints and month arrows are `filterTerms.ts`, shared with the desktop's filters. ----
  /** The filter sheet's button that clears the four filter types (never the search). */
  clearAll: 'Clear all',
  /** A filter type with no values to pick, in place of its box. */
  noneYet: 'None yet.',

  // ---- The Chat view (spec 2026-12-16-phone-chat-view `### Texts`, `## Copy`). Words the desktop
  //  already types (`Terminal`, `Copied`, `Open`, `Cancel`, `Could not copy.`) are not here: the
  //  phone has them in `mobile/src/copy.ts`. ----
  /** The mode switch's other segment (`Terminal` is `DESKTOP_WORDS.terminal`). */
  chat: 'Chat',
  /** A tool fold: the number counts every call, the names are unique (8 at most); `more` says
   *  names were left out: `Ran 9 tools: A1, …, A8, …`. */
  ranTools: (count: number, names: readonly string[], more: boolean): string =>
    `Ran ${count} ${count === 1 ? 'tool' : 'tools'}: ${names.join(', ')}${more ? ', …' : ''}`,
  /** The markers between messages. */
  interrupted: 'Interrupted.',
  apiError: 'Claude got an error from the API.',
  compacted: 'Conversation compacted.',
  /** Under an answer drawn from its first part (`cut` or `blocksCut`). */
  longMessage: 'Long message: showing the first part. Copy gets all of it.',
  /** Under a code block drawn from its first part. */
  longCode: 'Long code: Copy gets the whole message.',
  /** In place of `Show more` when the older part could not be read. */
  chatGap: 'The start of this conversation could not be read.',
  /** The chip that scrolls down to new messages while the operator reads further up. */
  newMessages: 'New messages',
  chatLoading: 'Loading the conversation.',
  chatEmptyLive: 'No messages yet.',
  chatEmptyPast: 'No messages in this conversation.',
  chatLoadFailed: 'Could not load the conversation.',
  chatNotFound: 'Could not find this conversation on the desktop.',
  /** A message's Copy refused with `too_large` (over `CHAT_COPY_MAX`). */
  copyTooLarge: 'Too long to copy from the phone.',
  /** The link sheet's action; the sheet shows the parsed host and URL. */
  openLink: 'Open link',
  /** No app on the phone took the link's URL (`Linking.openURL` rejected). */
  linkOpenFailed: 'Could not open the link.',
  /** The Past row's Read button (TalkBack), same shape as `Tags: <name>`. */
  readSession: (name: string): string => `Read: ${name}`,
  /** The past chat's top bar subtitle; `ended` is the Past row's own date text. */
  pastSessionEnded: (ended: string): string => `Past session · ${ended}`,

  // ---- Chat Send and Stop (spec 2026-12-22-phone-chat-send `### Texts`, `## Copy`). `Message`,
  //  `Send`, `Answer Claude first.` and `That session is no longer running.` are above. ----
  stop: 'Stop',
  /** After a send, while claude was not Working and while it was. */
  sent: 'Sent.',
  sentReadsNext: 'Sent. Claude reads it next.',
  /** Why a send was refused. */
  draftInTerminal: 'Finish or clear the draft in Terminal.',
  leftInTerminal: 'Not sent. The message may still be in Terminal: finish or clear it there.',
  claudeNotReady: 'Claude is not ready for a message. Check Terminal.',
  chatClaudeUntested: 'Chat cannot send to this claude version yet. Use Terminal.',
  sendFailed: 'Could not send the message.',
  sendFailedRetry: 'Could not send the message. Try again.',
  noRoomInTerminal: "Too long for the terminal's size now. Use Terminal.",
  noAnswerToSend: 'No answer from the desktop. Check Terminal before you send again.',
  /** Why Send is off for the typed text. */
  tooLongForChat: 'Too long for Chat (500 characters max). Use Terminal.',
  sendInTerminal: 'Send this one in Terminal.',
  /** `answerClaudeFirst` while the box holds text. */
  answerClaudeFirstKept: 'Answer Claude first. Your message is kept.',
  /** Stop's results. `stopMenuOpen` is for `stop_menu_open`: the screen is not claude's own input
   *  box, a menu or not. */
  stopMenuOpen: 'Could not stop Claude from Chat. Stop it in Terminal.',
  stopFailed: 'Could not stop Claude.',
  stopFailedRetry: 'Could not stop Claude. Try again.',
  stoppedNextStarted: 'Stopped. Claude started your next message.',

  // ---- The pending message and the dots (spec 2026-12-23-phone-chat-composer `### Texts`,
  // `## Copy`). -----------------------------------------------------------------------------------
  sendingMessage: 'Sending',
  queued: 'Queued',
  notSent: 'Not sent',
  mayHaveArrived: 'No answer. It may have arrived.',
  tapToEdit: 'Tap the message to edit it.',
  /** The dots' TalkBack name. */
  claudeWorking: 'Claude is working.',
  nothingNewFor: (time: string): string => `Nothing new for ${time}`
} as const
