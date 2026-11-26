// Programmatic API — start/stop/restart the listener from the settings store.
//
// A thin adapter over the generic state machine (`listenerLifecycle.ts`, where the idempotence, the
// never-crash containment and the async-bind rules (R11) are written and tested): the API's config
// is its port, its log tag is `api`, and its health values are the machine's.
// [.claude/rules/zod-boundaries.md; src/main/api/apiServer.ts]

import type { ApiHealth } from '../../shared/schemas/serverHealth'
import { createListenerLifecycle, type ListenerHandle } from '../listenerLifecycle'

export interface ApiLifecycle {
  /** Idempotent: start when enabled and not running; stop when disabled; restart on a port change. */
  apply(settings: { apiEnabled: boolean; apiPort: number }): void
  stop(): void
  /** The BOUND port while listening, else null (tests, Task 16's OpenAPI `servers[0].url`, a
   *  future Settings indicator). Null until `onListening` reports, so it never advertises a port
   *  the listener asked for but never got. */
  port(): number | null
}

export function createApiLifecycle(opts: {
  start: (
    port: number,
    onListening: (port: number) => void,
    onError: (errno: string) => void
  ) => ListenerHandle
  log?: (message: string) => void
  /** Every state the listener passes through, for Settings (server health, R11). */
  onState?: (state: ApiHealth) => void
}): ApiLifecycle {
  const core = createListenerLifecycle<number>({
    tag: 'api',
    same: (a, b) => a === b,
    start: opts.start,
    ...(opts.log !== undefined ? { log: opts.log } : {}),
    ...(opts.onState !== undefined ? { onState: opts.onState } : {})
  })
  return {
    apply: (settings) => core.apply(settings.apiEnabled ? settings.apiPort : null),
    stop: core.stop,
    port: core.port
  }
}
