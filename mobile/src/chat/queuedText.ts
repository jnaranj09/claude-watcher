// Which of claude's queued texts is a message's own. claude writes a queued text trimmed, while a
// phone keyboard leaves a space at the end, so outer spaces do not count: every look at `queued`
// goes through here.

/** The place of `text` in `queued`; -1 when claude does not hold it. */
export function queuedIndex(queued: readonly string[], text: string): number {
  const own = text.trim()
  return queued.findIndex((q) => q.trim() === own)
}

export const isQueued = (queued: readonly string[], text: string): boolean =>
  queuedIndex(queued, text) !== -1
