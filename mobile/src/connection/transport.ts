// What the native module (`modules/remote-service`) tells JS about the socket, and the module's
// shape as the connection layer sees it. The layer takes it as an argument, so tests pass a fake.
// The native side reports raw FACTS (close code, HTTP status); what they mean is `state.ts`.
import { z } from 'zod'

/** `native → JS` state events. Checked at the boundary (fail-closed; the event is not a frame). */
export const NativeStateEventSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('connecting') }).strict(),
  z.object({ kind: z.literal('open') }).strict(),
  /** The socket closed: the WebSocket close code (1006 when the peer vanished). */
  z.object({ kind: z.literal('closed'), code: z.number().int() }).strict(),
  /** The upgrade was answered with a plain HTTP status. */
  z.object({ kind: z.literal('upgradeRefused'), status: z.number().int() }).strict(),
  /** No TCP connection, or none within the connect timeout. */
  z.object({ kind: z.literal('failed') }).strict(),
  /** The address OkHttp refuses to build a request for: it never gets better, native gave up. */
  z.object({ kind: z.literal('badUrl') }).strict(),
  /** `stop()` ran, or native gave up (revoked, version mismatch): no reconnects until `start`. */
  z.object({ kind: z.literal('stopped') }).strict()
])
export type NativeStateEvent = z.infer<typeof NativeStateEventSchema>

export interface NativeStartConfig {
  /** `ws://<host>:<port>/v1/remote`. */
  url: string
  /** The device token: sent as `Authorization: Bearer`, never in the URL. */
  token: string
  /** Native sends `hello` itself on every open: alerts need a greeted socket while no JS runs. */
  protocolVersion: number
  appVersion: string
}

export interface RemoteNative {
  /** False when Android refused the foreground service: no socket is kept. */
  start(config: NativeStartConfig): boolean
  stop(): void
  /** Drop the socket, if any, and reconnect at once with the backoff reset. */
  reconnect(): void
  /** False when the socket is not open. */
  send(frameJson: string): boolean
  /** The newest state, for a listener that attaches after the socket opened. */
  currentState(): NativeStateEvent
  onFrame(listener: (frameJson: string) => void): () => void
  onState(listener: (event: unknown) => void): () => void
}
