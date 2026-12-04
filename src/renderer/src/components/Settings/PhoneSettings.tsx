// Settings → Phone (spec 2026-11-25 §5, §6): the Phone access switch, main's health line, Pair a
// phone with its QR code and countdown, the one paired device and Revoke → Confirm revoke. Main owns
// all of it (the server, the pairing code, the device); this draws `RemoteState` and sends four
// requests, each through `useAsyncAction` (one in flight, a visible result). The words come from
// `REMOTE_TERMS`; the health lines are written inline, as the API's are.
//
// The switch shows MAIN's answer (`health !== 'off'`), never the press: a switch main refused snaps
// back by itself. The QR code is a pairing secret on screen for at most 120 s: it goes when the
// countdown ends or a phone pairs.
import { useEffect, useState, type JSX } from 'react'
import { useAsyncAction } from '../../hooks/useAsyncAction'
import { useRemoteState } from '../../hooks/useRemoteState'
import { REMOTE_TERMS } from '../../copy/terms'
import { STORE_WRITE_FAILED_COPY } from '../../lib/storageHealthCopy'
import { STORE_WRITE_FAILED } from '../../../../shared/schemas/storageHealth'
import type { RemoteDeviceView, RemoteHealth } from '../../../../shared/schemas/remote'
import { ManageDialog, useManageDialogContext } from '../ManageDialog/ManageDialog'
import { Switch } from '../Switch/Switch'
import { qrCode, type QrCode } from './qrCode'
import styles from './Settings.module.css'

/** What a refused action says: main throws `store_write_failed` when the disk refused the write
 *  (the change was undone), which gets the storage sentence; anything else gets the action's own.
 *  The raw message is never shown (design.md). */
function refusalCopy(error: unknown, fallback: string): string {
  const code = error instanceof Error ? error.message : ''
  return code.includes(STORE_WRITE_FAILED) ? STORE_WRITE_FAILED_COPY : fallback
}

/** Main's health, in the operator's words (the same shape as the API's health lines). */
const HEALTH_LINE: Record<RemoteHealth, string> = {
  off: 'Off',
  starting: 'Starting…',
  listening: 'Listening on Tailscale',
  no_tailscale: 'Tailscale not found',
  port_in_use: 'Port in use',
  failed: 'Could not start'
}

/** A pairing offer in view: the picture, when it ends, and when it was asked for. */
interface Offer {
  qr: QrCode
  expiresAt: number
  askedAt: number
}

/** The quiet zone around the code, in modules (the QR spec asks for four). */
const QUIET = 4

export function PhoneSettings(): JSX.Element {
  const { actions } = useManageDialogContext()
  const state = useRemoteState()
  const health = state?.health ?? 'off'
  const device = state?.device ?? null

  const setEnabled = useAsyncAction(async (enabled: boolean): Promise<void> => {
    try {
      await window.remote.setEnabled(enabled)
      actions.showSuccess('Saved')
    } catch (error: unknown) {
      console.warn('[claude-watcher][remote] code=set_enabled_failed')
      actions.setError(refusalCopy(error, REMOTE_TERMS.saveFailed))
    }
  })

  return (
    <>
      <div className={styles.row}>
        <label className={styles.label} htmlFor="settings-phone-enabled">
          {REMOTE_TERMS.access}
        </label>
        <div className={styles.controlGroup}>
          <Switch
            id="settings-phone-enabled"
            testId="settings-phone-enabled"
            checked={health !== 'off'}
            disabled={setEnabled.busy}
            onChange={(next) => void setEnabled.run(next)}
          />
        </div>
      </div>
      <p className={styles.hint} data-testid="settings-phone-health">
        {HEALTH_LINE[health]}
      </p>
      {health === 'listening' && <PairingOffer device={device} />}
      <PairedDevice device={device} />
    </>
  )
}

/** Pair a phone: the button, and while a code is live its QR picture and countdown. */
function PairingOffer({ device }: { device: RemoteDeviceView | null }): JSX.Element {
  const { actions } = useManageDialogContext()
  const [offer, setOffer] = useState<Offer | null>(null)
  const [now, setNow] = useState(() => Date.now())

  // The countdown ticks only while a code is on screen.
  const showing = offer !== null
  useEffect(() => {
    if (!showing) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [showing])

  const pair = useAsyncAction(async (): Promise<void> => {
    try {
      const result = await window.remote.pairStart()
      if (!result.ok) {
        actions.setError(REMOTE_TERMS.pairFailed)
        return
      }
      // The payload the phone's scanner reads (spec §6): {v:1, host, port, code}.
      const qr = qrCode(
        JSON.stringify({ v: 1, host: result.host, port: result.port, code: result.code })
      )
      const asked = Date.now()
      setNow(asked)
      setOffer({ qr, expiresAt: result.expiresAt, askedAt: asked })
      actions.setError(null)
    } catch {
      console.warn('[claude-watcher][remote] code=pair_start_failed') // never the code
      actions.setError(REMOTE_TERMS.pairFailed)
    }
  })

  const seconds = offer === null ? 0 : Math.max(0, Math.ceil((offer.expiresAt - now) / 1000))
  // A phone paired after the code was asked for: the code is spent.
  const claimed = offer !== null && device !== null && device.pairedAt >= offer.askedAt
  return (
    <>
      <div className={styles.pairRow}>
        <ManageDialog.GhostButton
          testId="settings-phone-pair"
          busy={pair.busy}
          onClick={() => void pair.run()}
        >
          {REMOTE_TERMS.pair}
        </ManageDialog.GhostButton>
      </div>
      {offer !== null && !claimed && seconds > 0 && (
        <div className={styles.qrBox}>
          <QrPicture qr={offer.qr} />
          <p className={styles.hint} data-testid="settings-phone-countdown">
            {REMOTE_TERMS.codeExpires(seconds)}
          </p>
        </div>
      )}
    </>
  )
}

function QrPicture({ qr }: { qr: QrCode }): JSX.Element {
  const side = qr.size + 2 * QUIET
  return (
    <svg
      role="img"
      aria-label={REMOTE_TERMS.qrLabel}
      viewBox={`${-QUIET} ${-QUIET} ${side} ${side}`}
      className={styles.qr}
      shapeRendering="crispEdges"
    >
      {/* A scanner needs dark modules on a light quiet zone whatever the theme: fixed black on
          white, never a theme token (a theme could make the code unreadable). */}
      <rect x={-QUIET} y={-QUIET} width={side} height={side} fill="white" />
      <path d={qr.path} fill="black" data-testid="settings-phone-qr-path" />
    </svg>
  )
}

/** The paired device, its last contact and Revoke → Confirm revoke. */
function PairedDevice({ device }: { device: RemoteDeviceView | null }): JSX.Element {
  const { actions } = useManageDialogContext()
  const revoke = useAsyncAction(async (): Promise<void> => {
    try {
      await window.remote.revoke()
      actions.disarm()
      actions.setError(null)
    } catch (error: unknown) {
      console.warn('[claude-watcher][remote] code=revoke_failed')
      actions.setError(refusalCopy(error, REMOTE_TERMS.revokeFailed))
    }
  })

  return (
    <>
      <div className={styles.row}>
        <span className={styles.label}>
          {device === null ? REMOTE_TERMS.noPhone : REMOTE_TERMS.paired(device.name)}
        </span>
        {device !== null && (
          <div className={styles.controlGroup}>
            <ManageDialog.Delete
              testId="settings-phone-revoke"
              label={REMOTE_TERMS.revoke}
              confirmLabel={REMOTE_TERMS.confirmRevoke}
              busy={revoke.busy}
              onConfirm={() => void revoke.run()}
            />
          </div>
        )}
      </div>
      {device !== null && (
        <p className={styles.hint} data-testid="settings-phone-last-contact">
          {REMOTE_TERMS.lastContact(new Date(device.lastSeenAt).toLocaleString())}
        </p>
      )}
    </>
  )
}
