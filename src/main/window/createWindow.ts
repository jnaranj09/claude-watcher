import { BrowserWindow } from 'electron'
import type { IPty } from 'node-pty'
import type { SettingsStore } from '../persistence/settings'
import type { ApiLifecycle } from '../api/apiLifecycle'
import type { RemoteWiring } from '../remote/wireRemote'
import type { ThemeLifecycle } from '../themes/themeLifecycle'
import { chosenWallpaper } from '../themes/themeApplyTrigger'
import { installLinkGuards, type ExternalLinks } from '../links/externalLinks'
import type { QuitGuardState } from '../lifecycle/quitGuard'
import type { RendererSource } from '../ipc/trustedIpc'
import { PROFILE } from '../profile'
import type { SessionHub } from '../hub/sessionHub'
import { createWindowView } from '../hub/windowView'
import { initialWindowSize, trackWindowSize } from './windowSize'

/** What the main window reads from the app. Paths and the renderer source are resolved by
 *  index.ts; state it assigns after app-ready is read through GETTERS. */
export interface CreateWindowDeps {
  smoke: boolean
  /** The app icon (Linux sets it on the window). */
  icon: string
  /** The built preload script. */
  preloadPath: string
  rendererSource: RendererSource
  quitGuardState: QuitGuardState
  externalLinks: ExternalLinks
  ptys: Map<Electron.WebContents, IPty>
  getSettingsStore: () => SettingsStore | null
  getApiLifecycle: () => ApiLifecycle | null
  /** The phone remote; its stored switch is applied with the API's, on the first load. */
  getRemote?: () => RemoteWiring | null
  getThemeLifecycle: () => ThemeLifecycle | null
  /** The session hub, built at app-ready before this window; null in smoke mode. */
  getHub: () => SessionHub | null
  /** Quit: archive the live sessions, then stop every terminal (index.ts). */
  teardownWindowTerminals: () => void
  /** The window's renderer loaded (`did-finish-load`): memory's held save results go to it. */
  rendererLoaded: (wc: Electron.WebContents) => void
}

/** Builds `createWindow`; index.ts calls it at app-ready and from `activate`. */
export function makeCreateWindow(deps: CreateWindowDeps): () => void {
  const {
    smoke: SMOKE,
    icon,
    preloadPath,
    rendererSource: RENDERER_SOURCE,
    quitGuardState,
    externalLinks,
    ptys,
    getSettingsStore,
    getApiLifecycle,
    getRemote,
    getThemeLifecycle,
    getHub,
    teardownWindowTerminals,
    rendererLoaded
  } = deps

  return function createWindow(): void {
    // The window opens at the operator's last size (window/windowSize.ts), except in SMOKE and the
    // scripted profiles, which need the same start size on every run.
    const rememberSize = !SMOKE && PROFILE.rememberWindowSize
    const savedSize = rememberSize ? (getSettingsStore()?.get().windowSize ?? null) : null

    // Create the browser window.
    const mainWindow = new BrowserWindow({
      ...initialWindowSize(savedSize),
      show: false,
      autoHideMenuBar: true,
      ...(process.platform === 'linux' ? { icon } : {}),
      webPreferences: {
        preload: preloadPath,
        // Security posture (Story 0.1 AC-1 / Guardrail #5): NEVER weaken these.
        // node-pty runs in MAIN; the renderer stays sandboxed and talks via the
        // typed preload bridge only.
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false
      }
    })

    // A dev-profile window says so in its title, so it is never mistaken for the installed app.
    if (PROFILE.titleSuffix !== '') {
      mainWindow.on('page-title-updated', (e, title) => {
        e.preventDefault()
        mainWindow.setTitle(title + PROFILE.titleSuffix)
      })
    }

    // A window that was maximized when its size was saved opens maximized again.
    const reveal = (): void => {
      if (savedSize?.maximized === true && !mainWindow.isMaximized()) mainWindow.maximize()
      mainWindow.show()
    }

    mainWindow.on('ready-to-show', reveal)

    if (rememberSize) {
      trackWindowSize(mainWindow, (windowSize) => {
        try {
          getSettingsStore()?.set({ windowSize })
        } catch {
          // The store refused the value (it re-validates); the next resize tries again.
          console.warn('[claude-watcher][window] code=window_size_save_failed')
        }
      })
    }

    // Fallback show (2026-08-03). `ready-to-show` fires off the renderer's FIRST PAINTED FRAME.
    // With hardware acceleration disabled (2026-08-03 to 2026-09-22; see the "GPU ON" block in
    // src/main/index.ts) it never fired at all on this KWin/Wayland host, so
    // `show()` was never called and the app ran headless: process alive, window never mapped, no
    // error anywhere. `did-finish-load` fires off the DOM/load lifecycle instead, so it is
    // independent of whether a frame ever reached the compositor. `reveal()` is idempotent, and
    // whichever event lands first wins — the normal path is unchanged.
    mainWindow.webContents.once('did-finish-load', () => {
      if (!mainWindow.isDestroyed() && !mainWindow.isVisible()) reveal()
    })

    // Programmatic API — the FIRST apply of the persisted setting: here, not on app-ready.
    //
    // `POST /v1/sessions` no longer needs the RENDERER: main spawns the pty and mints the session id
    // itself (`hub.launchAndSpawn`, spec 2026-11-25 §2), so the timing below is not load-bearing for
    // a create. It is left as it was: the listener starts once the renderer's own code runs, and
    // `sessions.list`, `.get` and `.events` still answer `no_window` (503, retryable) until the hub
    // has this window attached on `ready-to-show`, which may land after this.
    //
    // `apply` is idempotent, so the `activate` path re-creating a window re-applies to no effect,
    // and a null settings store (it is built before createWindow runs) simply skips the start.
    //
    // SMOKE owns the listener itself (app-ready applies `{ apiEnabled: true, apiPort: 0 }` so the
    // verdict can fetch `/docs` and `/openapi.json` from inside the asar). The smoke settings store
    // is in-memory with `apiEnabled: false`, so applying it HERE would stop that listener before the
    // report is taken — verified: the packaged run logged `code=listening port=39545` and then
    // `code=stopped`, and the verdict came back `api: { docs: 0, openapi: 0 }`.
    mainWindow.webContents.once('did-finish-load', () => {
      if (SMOKE) return
      const settingsStore = getSettingsStore()
      if (settingsStore === null) return
      getApiLifecycle()?.apply(settingsStore.get())
    })
    // The phone remote's stored switch, at the same moment and for the same reason (the renderer
    // must be running to receive the state push). It does nothing under SMOKE.
    mainWindow.webContents.once('did-finish-load', () => getRemote?.()?.applyStored())

    // Custom themes — the FIRST apply of the persisted theme, here for the same reason as the API
    // above: the renderer must be running to receive the push. The renderer also asks for a reload
    // once its subscription is up (App.tsx), so a push that lands before the effect subscribed is
    // not lost. Runs in SMOKE too: the in-memory store's themeId is `default`, no disk is read.
    mainWindow.webContents.once('did-finish-load', () => {
      const settingsStore = getSettingsStore()
      if (settingsStore === null) return
      const s = settingsStore.get()
      getThemeLifecycle()?.apply(s.themeId, chosenWallpaper(s))
    })

    // Memory's save results (ruling R38): a result produced before this renderer loaded (the
    // start's catch-up runs before the window exists) is held in main and delivered here, once.
    mainWindow.webContents.once('did-finish-load', () => {
      if (!mainWindow.isDestroyed()) rendererLoaded(mainWindow.webContents)
    })

    // Story 4.2 (FR-14 / UX-DR25 / FROZEN #4 / Epic-4 DECISION #2) — minimize-to-taskbar.
    // A title-bar window-close MINIMIZES instead of quitting: `e.preventDefault()` + `minimize()`.
    // `isQuitting` (quitGuardState) flips true ONLY when a real quit PROCEEDS (guard passed /
    // nothing-live). On a real quit, this handler falls through (lets Electron close the window
    // normally so `window-all-closed` fires → `app.quit()` → before-quit sees isQuitting=true
    // and short-circuits). Sessions keep running; the tray badge stays live (badge.ts UNTOUCHED).
    //
    // ZERO `window.show()`/raise/focus anywhere (Epic-4 DECISION #2 — strictest no-self-raise).
    // Restore is 100% DE-native (the taskbar entry). A minimized window NEVER fires
    // `window-all-closed` (it is not closed), so the `window-all-closed → app.quit()` path
    // (below) still composes correctly: only a REAL quit close triggers it.
    //
    // [Source: epics.md Epic-4 DECISION #2 (line 190); UX-DR25 (line 111); EXPERIENCE.md:122-126]
    mainWindow.on('close', (e) => {
      if (!quitGuardState.isQuitting) {
        e.preventDefault()
        mainWindow.minimize()
      }
    })

    // The app never opens a second window and never navigates away from its own page: a
    // `window.open` or a navigation to an http(s) URL goes to the OS default browser, anything
    // else is refused (src/main/links/externalLinks.ts).
    installLinkGuards(mainWindow.webContents, externalLinks)

    // CAPTURED BEFORE destruction: by the time `'closed'` fires the BrowserWindow is destroyed
    // and even the `webContents` GETTER throws `Object has been destroyed` (Electron surfaces it
    // as the main-process error popup on every real quit — the tray-Quit bug). The `ptys` map keys
    // by the WebContents OBJECT reference, which stays valid as a Map key after destruction, so
    // capturing at registration time is both safe and sufficient.
    const closedWc = mainWindow.webContents
    mainWindow.on('closed', () => {
      const wc = closedWc
      ptys.get(wc)?.kill()
      ptys.delete(wc)
      // Story 3.1 / Story 4.1 — stop every embedded terminal via the shared
      // teardownWindowTerminals helper (explicit MAIN stop: every port.close() THEN pty.kill(),
      // inside terminalManager.destroyAll). B-1/M-2 hard constraint: NEVER rely on an incidental
      // renderer unmount to kill PTYs (App.tsx ~199-203 M-2 latch WARNING). `closed` happens only
      // on quit (a title-bar close minimizes), and teardownAllSessions (before-quit) already ran:
      // this is then a safe idempotent no-op.
      //
      // BEFORE the hub lets go (Past sessions, D-3): it first ARCHIVES the live sessions through the
      // hub's board. The stops themselves fire no onExit.
      teardownWindowTerminals()
      // Spec 2026-11-25 §1 quit order: the hub stops pushing to this window, then stops the
      // engine and closes the hook listener. `closed` happens only on quit (a title-bar close
      // minimizes, above).
      const hub = getHub()
      hub?.detachWindow()
      hub?.dispose()
    })

    // The window's view of the hub (hub/windowView.ts). It is built HERE, before the page loads,
    // because it listens to every `did-finish-load` (reload recovery sends the snapshot there) and
    // the first load usually ends before `ready-to-show`. Smoke mode has no hub and no view.
    const hubView = SMOKE
      ? null
      : createWindowView(mainWindow, () => getHub()?.watchSnapshot() ?? null)

    // Story 6.4 — the session hub starts pushing to this window once it is ready to show (the
    // renderer can receive CH.watchEvents deltas by then).
    mainWindow.on('ready-to-show', () => {
      if (hubView !== null) getHub()?.attachWindow(hubView)
    })

    // HMR for renderer base on electron-vite cli.
    // Load the remote URL for development or the local html file for production.
    // Load failures surface via the `did-fail-load` webContents event, so the load
    // promise is intentionally fire-and-forget (voided to satisfy no-floating-promises).
    if (RENDERER_SOURCE.kind === 'dev') {
      void mainWindow.loadURL(RENDERER_SOURCE.url)
    } else {
      void mainWindow.loadFile(RENDERER_SOURCE.path)
    }
  }
}
