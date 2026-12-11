// The ONE seam `index.ts` calls for the phone remote (spec 2026-11-25 §5): it builds the store, the
// pairing and the lifecycle, registers the four IPC channels, and pushes the state on every change.
// With `files` it also hands the file transfer's stores to the server's file routes and to each
// socket's session (spec 2026-11-27). With `tags` and `pastSessions` each socket also gets the
// tag list and the Past change signal (spec 2026-12-10, read only). `enabled()` / `paired()` tell
// a launch and the files tool whether the feature is on and a phone is paired.
// Wiring only: the decisions live in the units it joins (each unit-tested). No `electron` import —
// the window push, the data dir and the storage reporter come in as values.
//
// Under SMOKE it does nothing (no listener, no IPC, no file): the smoke run never touches the
// network, and the packaged smoke has no Tailscale.
//
// The stored `enabled` is applied once the window's first `did-finish-load` (`applyStored`), as the
// API's is: the renderer must be running to receive the state push.
import { networkInterfaces } from 'node:os'
import { randomBytes } from 'node:crypto'
import {
  RemoteStateSchema,
  type RemoteHealth,
  type RemotePairStartResult,
  type RemoteState
} from '../../shared/schemas/remote'
import type { StorageProblemCode } from '../../shared/schemas/storageHealth'
import { registerRemoteIpc } from '../ipc/registerRemoteIpc'
import type { TrustedIpc } from '../ipc/trustedIpc'
import { PROFILE, REMOTE_PORTS, type ProfileName } from '../profile'
import { createPairing } from './pairing'
import { createRemoteLifecycle } from './remoteLifecycle'
import type { OfferStore, UploadStore } from '../files/types'
import type { RemoteFilesDeps } from './remoteFiles'
import { createRemoteServer, type RemoteServer } from './remoteServer'
import { createRemoteSessions, type RemoteSessionDeps } from './remoteSession'
import { createRemoteStore } from './remoteStore'

export interface RemoteWiring {
  /** Apply the stored switch (once, after the window's first load). Idempotent. */
  applyStored(): void
  /** Quit: close the listener and every socket. */
  stop(): void
  /** The stored switch ("the remote feature is on"), not whether the server listens. */
  enabled(): boolean
  /** A phone is paired: the stored device is not null. */
  paired(): boolean
}

export function wireRemote(deps: {
  /** `app.getPath('userData')`. */
  dir: string
  ipc: TrustedIpc
  /** Send a validated state to the window(s). */
  push: (state: RemoteState) => void
  /** `storageHealth.reporterFor('remote')`. */
  report: (code: StorageProblemCode) => void
  smoke: boolean
  /** The per-socket session's collaborators (the hub, the terminal manager, the command list and
   *  its context), read when the FIRST phone connects: they exist only after app-ready. Null: not
   *  ready, the socket is closed (1013, try again later). Absent (tests of the wiring alone): a
   *  socket only keeps alive. */
  sessionDeps?: () => Omit<
    RemoteSessionDeps,
    'onHello' | 'log' | 'offers' | 'tags' | 'pastSessions'
  > | null
  /** The file transfer's stores (spec 2026-11-27): the upload store and the offer store reach the
   *  file routes, and the offer list reaches each socket as `files.offers`. Absent: the file
   *  routes are 404 and no offer list is sent. */
  files?: {
    uploads: Pick<UploadStore, 'save'>
    offers: Pick<OfferStore, 'open' | 'list' | 'onChange'>
  }
  /** The tag list and the Past store's change signal (spec 2026-12-10): each socket gets `tags`
   *  and `past.changed`. Absent: neither frame is sent. */
  tags?: RemoteSessionDeps['tags']
  pastSessions?: RemoteSessionDeps['pastSessions']
  log?: (message: string) => void
  /** Tests only: default to the app's profile and its remote port. */
  profile?: ProfileName
  port?: number
}): RemoteWiring {
  if (deps.smoke)
    return { applyStored: () => {}, stop: () => {}, enabled: () => false, paired: () => false }

  const log = deps.log ?? ((m: string): void => console.warn(m))
  const profile = deps.profile ?? PROFILE.name
  const store = createRemoteStore({ dir: deps.dir, report: deps.report, log })
  const pairing = createPairing({ now: Date.now, random: randomBytes })
  let health: RemoteHealth = 'off'
  let server: RemoteServer | null = null
  /** Built once, at the first connection: it holds the one viewer slot every socket shares. */
  let sessions: ReturnType<typeof createRemoteSessions> | null = null
  const attach: NonNullable<Parameters<typeof createRemoteServer>[0]['attach']> = (
    socket,
    device
  ) => {
    if (sessions === null) {
      // Runs inside the upgrade callback: a store that is not ready throws here, and that must not
      // be an uncaught exception in main. Fail closed (the phone retries), by code only.
      let ready: ReturnType<NonNullable<typeof deps.sessionDeps>> | undefined
      try {
        ready = deps.sessionDeps?.()
      } catch {
        log('[claude-watcher][remote] code=session_deps_failed')
      }
      if (ready === undefined || ready === null) {
        socket.close(1013)
        return
      }
      sessions = createRemoteSessions({
        ...ready,
        ...(deps.files === undefined ? {} : { offers: deps.files.offers }),
        ...(deps.tags === undefined ? {} : { tags: deps.tags }),
        ...(deps.pastSessions === undefined ? {} : { pastSessions: deps.pastSessions }),
        // `lastSeenAt` is written on each `hello`, not on every pong (spec §5).
        onHello: () => {
          store.touchLastSeen(Date.now())
          push()
        },
        log
      })
    }
    sessions(socket, device)
  }

  function state(): RemoteState {
    const device = store.get().device
    return {
      health,
      device:
        device === null
          ? null
          : { name: device.name, pairedAt: device.pairedAt, lastSeenAt: device.lastSeenAt }
    }
  }

  /** Validated AT SOURCE; a bad state is dropped, by path and code only. */
  function push(): void {
    const r = RemoteStateSchema.safeParse(state())
    if (!r.success) {
      const issue = r.error.issues[0]
      log(
        `[claude-watcher][remote] code=state_dropped path=${issue?.path.join('.') ?? ''} issue=${issue?.code ?? ''}`
      )
      return
    }
    deps.push(r.data)
  }

  /** The file routes' deps: the phone names a terminal, the hub `sessionDeps` gives maps it to
   *  its session at each request (a hub that is not ready, or a throw, is no session: 404). */
  const files: RemoteFilesDeps | undefined =
    deps.files === undefined
      ? undefined
      : {
          uploads: deps.files.uploads,
          offers: deps.files.offers,
          sessionIdForTerminal: (terminalId) => {
            try {
              return deps.sessionDeps?.()?.hub.sessionIdForTerminal(terminalId) ?? null
            } catch {
              log('[claude-watcher][remote] code=session_deps_failed')
              return null
            }
          }
        }

  const lifecycle = createRemoteLifecycle({
    profile,
    profilePort: deps.port ?? REMOTE_PORTS[profile],
    interfaces: networkInterfaces,
    start: (host, port, onListening, onError) => {
      const created = createRemoteServer({
        host,
        port,
        store,
        pairing,
        now: Date.now,
        onListening,
        onError,
        onDeviceChange: push,
        ...(deps.sessionDeps !== undefined ? { attach } : {}),
        ...(files === undefined ? {} : { files }),
        log
      })
      server = created
      return {
        close: () => {
          created.close()
          pairing.cancel()
          if (server === created) server = null
        }
      }
    },
    log,
    onState: (next) => {
      health = next
      push()
    }
  })

  function applyStored(): void {
    const file = store.get()
    lifecycle.apply({ enabled: file.enabled, port: file.port })
  }

  registerRemoteIpc(deps.ipc, {
    state,
    setEnabled(enabled) {
      store.setEnabled(enabled) // throws store_write_failed, the switch unchanged
      applyStored()
      return state()
    },
    pairStart(): RemotePairStartResult {
      const at = lifecycle.address()
      if (at === null) return { ok: false, code: 'remote_not_listening' }
      return { ok: true, host: at.host, port: at.port, ...pairing.start() }
    },
    revoke() {
      if (server !== null) server.revoke()
      else {
        store.setDevice(null)
        push()
      }
    }
  })

  return {
    applyStored,
    stop: () => lifecycle.stop(),
    enabled: () => store.get().enabled,
    paired: () => store.get().device !== null
  }
}
