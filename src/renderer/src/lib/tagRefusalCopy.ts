// The desktop's reader of a tag write refusal (spec 2026-12-10 "Desktop renderer"). Electron wraps
// an invoke rejection as "Error invoking remote method '…': Error: <code>", so the code is never
// the whole message: it is matched as a substring against the keys of the shared code-keyed map
// (`shared/copy/tagTerms.ts`), a key that contains another key tried first. No key of either map
// contains another today (tagRefusalCopy.test.ts pins it), so the order is a safety net. Never
// renders the message itself.

/** The key of `copy` found inside the error's message, or null (no Error, or no mapped code). */
export function tagRefusalCode(
  err: unknown,
  copy: Readonly<Record<string, string>>
): string | null {
  const text = err instanceof Error ? err.message : ''
  const longestFirst = Object.keys(copy).sort((a, b) => b.length - a.length)
  return longestFirst.find((code) => text.includes(code)) ?? null
}
