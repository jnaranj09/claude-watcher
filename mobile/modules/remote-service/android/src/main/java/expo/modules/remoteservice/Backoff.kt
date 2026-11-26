package expo.modules.remoteservice

/** Phone reconnect backoff (spec Constants): 1 s, doubling to 30 s. `reset` after a socket opens. */
class Backoff(private val initialMs: Long = 1_000, private val maxMs: Long = 30_000) {
  private var nextMs = initialMs

  /** The delay before the next attempt; the one after is doubled, capped at the maximum. */
  fun next(): Long {
    val delay = nextMs
    nextMs = minOf(nextMs * 2, maxMs)
    return delay
  }

  fun reset() {
    nextMs = initialMs
  }
}
