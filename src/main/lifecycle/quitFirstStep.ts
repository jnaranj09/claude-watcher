// The quit's first step (`TeardownDeps.quitExtractor`, run first by `teardownAllSessions` on both
// quit paths): the scripted-send core is disposed, so every send in flight settles before the
// terminals go and nothing more is written, then memory's extractor quits (a running save call
// gets its SIGKILL now, R17). The dispose is contained on its own, so a throw there never costs
// the save call its kill. Out of `index.ts` so a test reaches it.

export interface QuitFirstStepDeps {
  /** `SendWiring.dispose`. */
  disposeSend: () => void
  /** `Extractor.quit`. */
  extractorQuit: () => void
  /** Code-only log sink. */
  log: (line: string) => void
}

export function quitFirstStep(deps: QuitFirstStepDeps): void {
  try {
    deps.disposeSend()
  } catch {
    deps.log('[claude-watcher][quit] code=send_dispose_failed')
  }
  deps.extractorQuit()
}
