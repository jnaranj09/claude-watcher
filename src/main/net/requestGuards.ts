// The two request checks every listener of this app makes, in one place so a fix lands once:
//   - the constant-time secret compare (the API bearer check, the MCP session tokens, the remote
//     server's device token and pairing code), and
//   - the browser guard: a request carrying an `Origin` header comes from a web page (a browser
//     stamps it on every cross-origin request, `no-cors` included), never from claude or the phone.
// Nothing here logs: the callers log a CODE, never the secret or the origin (it names the page).
// [src/main/api/apiServer.ts; src/main/hooks/hookServer.ts; src/main/remote/remoteServer.ts]
import { createHash, timingSafeEqual } from 'node:crypto'
import type { IncomingHttpHeaders } from 'node:http'

/** sha256 of a secret: a fixed length, so `timingSafeEqual` can compare any two secrets. */
export function sha256Digest(secret: string): Buffer {
  return createHash('sha256').update(secret).digest()
}

/** Two sha256 digests (Buffers), compared in constant time. */
export function digestBuffersEqual(a: Buffer, b: Buffer): boolean {
  return timingSafeEqual(a, b)
}

/** Constant-time compare of two secret STRINGS after hashing — hashing gives `timingSafeEqual` equal
 *  lengths without leaking the real secret's length through a fast reject. */
export function secretsEqual(given: string, secret: string): boolean {
  return digestBuffersEqual(sha256Digest(given), sha256Digest(secret))
}

/** The token of an `Authorization: Bearer <token>` header value, or null. The one place a Bearer
 *  header is parsed (the API, the MCP endpoints, the memory mod's routes, the remote server). */
export function bearerToken(authorization: string | undefined): string | null {
  if (authorization === undefined || !authorization.startsWith('Bearer ')) return null
  return authorization.slice('Bearer '.length)
}

/** An `Authorization: Bearer <token>` header against the expected token. */
export function bearerMatches(header: string | undefined, token: string): boolean {
  const given = bearerToken(header)
  return given !== null && secretsEqual(given, token)
}

/** True when the request names an Origin (a browser page sent it). */
export function hasOriginHeader(headers: IncomingHttpHeaders): boolean {
  return headers.origin !== undefined
}
