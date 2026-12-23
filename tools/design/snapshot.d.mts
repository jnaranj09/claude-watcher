// Types for snapshot.mjs (tests/main/designTokens.guard.test.ts imports it).
export interface DesignSnapshot {
  /** SHA-256 of the .fig the snapshot was made from. */
  sha256: string
  /** Token name (the CSS name without `--`) → its value; colours are lower-case hex. */
  tokens: Record<string, string | number>
  /** Names of every component, sorted (duplicates kept, so the parity guard can flag them). */
  components: string[]
}
export function snapshotOf(raw: unknown, sha256: string): DesignSnapshot
