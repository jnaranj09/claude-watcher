// The remote server's constants (spec 2026-11-25 Constants: that table owns each value).
// Pure: no electron. The protocol's own constants (frames, version) are `shared/remote/protocol.ts`.

/** Pairing code lifetime. */
export const PAIR_CODE_TTL_MS = 120_000
/** Bytes of randomness in a pairing code and in a device token (hex-encoded on the wire). */
export const REMOTE_SECRET_BYTES = 32
/** Main sends a WebSocket ping this often (a control frame; the phone's library pongs). */
export const REMOTE_PING_MS = 20_000
/** A socket with no frame and no pong for this long is closed. */
export const REMOTE_STALE_MS = 45_000
/** Largest frame accepted (`ws` closes the socket with 1009 past it). */
export const REMOTE_MAX_PAYLOAD = 1024 * 1024
/** Retry while enabled and the Tailscale address is not there yet. */
export const REMOTE_TAILSCALE_RETRY_MS = 30_000
/** Largest `POST /v1/remote/pair` body. A code and a device name fit in a fraction of it. */
export const REMOTE_PAIR_MAX_BODY_BYTES = 4 * 1024
/** Close code for a revoked or replaced device (the phone shows `revoked`). */
export const CLOSE_REVOKED = 4401
/** The WebSocket upgrade path and the pairing path. */
export const REMOTE_WS_PATH = '/v1/remote'
export const REMOTE_PAIR_PATH = '/v1/remote/pair'
/** Every request's deadline to arrive in full (Node's own `requestTimeout` default). The server
 *  enforces it per request, so an authenticated file route can get longer. */
export const REMOTE_REQUEST_TIMEOUT_MS = 300_000
/** An authenticated file route's deadline: a 50 MB upload on a slow link must not be cut at 300 s. */
export const REMOTE_FILE_TIMEOUT_MS = 30 * 60 * 1000
