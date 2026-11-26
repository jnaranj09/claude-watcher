package expo.modules.remoteservice

/**
 * Whether native gives up reconnecting (spec §7 states). Native may have no JS to ask, so it decides
 * alone; `mobile/src/connection/state.ts` maps the same facts to what the screen shows.
 *  - close 4401: the device was revoked or replaced (`revoked`);
 *  - close 1008: the protocol version differs (`versionMismatch`);
 *  - HTTP 401 on upgrade: the token is no longer known (`revoked`).
 * Every other failure (no TCP, 1001, 1006, 1013, HTTP 403/404/5xx) is retried with the backoff.
 */
object CloseDecision {
  const val CLOSE_REVOKED = 4401
  const val CLOSE_VERSION_MISMATCH = 1008

  fun stopsAfterClose(code: Int): Boolean = code == CLOSE_REVOKED || code == CLOSE_VERSION_MISMATCH

  fun stopsAfterRefused(httpStatus: Int): Boolean = httpStatus == 401

  /**
   * The code to answer a peer's close with: its own, unless the protocol forbids sending it (1005 and
   * 1006 are only ever reported, never sent; OkHttp refuses 1004-1006, 1015-2999 and anything outside
   * 1000-4999), then a normal 1000.
   */
  fun replyCode(code: Int): Int =
    if (code < 1000 || code >= 5000 || code in 1004..1006 || code in 1015..2999) 1000 else code
}
