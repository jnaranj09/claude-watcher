// The line for a refused `past.open`: one sentence per code the operator can act on, the generic
// one for the rest (`hooks_unavailable`, a timeout, anything that is not an `RpcError`). The
// `session_not_found` and `already_open` lines are the shared Past refusal words
// (`PAST_TAG_REFUSAL_COPY`), the same the desktop shows for the same codes.
import { PAST_TAG_REFUSAL_COPY } from '@shared/copy/tagTerms'
import { RpcError, type RpcFailureCode } from '../connection/rpc'
import { WORDS } from '../copy'

/** Keyed by the wire's own code type, so a misspelled code does not compile. */
const LINES: Partial<Record<RpcFailureCode, () => string>> = {
  session_not_found: () => PAST_TAG_REFUSAL_COPY.session_not_found,
  folder_missing: () => WORDS.pastFolderMissing,
  already_open: () => PAST_TAG_REFUSAL_COPY.already_open,
  transcript_missing: () => WORDS.pastTranscriptMissing,
  session_running_elsewhere: () => WORDS.pastRunningElsewhere,
  claude_version: () => WORDS.pastClaudeVersion()
}

export function pastOpenErrorLine(err: unknown): string {
  const line = err instanceof RpcError ? LINES[err.code] : undefined
  return line === undefined ? WORDS.couldNotOpenSession : line()
}

/** The record is already live: the screen goes to its terminal instead of showing a line. */
export function isAlreadyOpen(err: unknown): boolean {
  return err instanceof RpcError && err.code === 'already_open'
}
