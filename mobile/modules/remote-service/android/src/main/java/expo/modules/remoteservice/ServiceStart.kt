package expo.modules.remoteservice

/**
 * Starting the foreground service can be refused (Android 12+: `ForegroundServiceStartNotAllowedException`,
 * a missing permission), both at `startForegroundService` and at `startForeground` inside
 * `RemoteService.onStartCommand`. A socket with no foreground service would be killed with the process in the
 * background, so a refused start stops THAT epoch's connection (a newer `start` is left alone) and
 * the caller tells JS.
 */
object ServiceStart {
  /** True when the service started; false when it was refused and the epoch's connection was stopped. */
  fun launch(epoch: Int, startService: () -> Unit, stopEpoch: (Int) -> Unit): Boolean =
    try {
      startService()
      true
    } catch (_: Exception) {
      stopEpoch(epoch)
      false
    }

  /**
   * What `RemoteService.onStartCommand` does, as a decision: promote the service with
   * `startForeground` (which can throw, see above), and stop the service when that was refused or
   * the connection already gave up before this ran. True: keep running.
   */
  fun onStartCommand(
    epoch: Int,
    connectionGaveUp: Boolean,
    startForeground: () -> Unit,
    failEpoch: (Int) -> Unit
  ): Boolean {
    if (!launch(epoch, startForeground, failEpoch)) return false
    return !connectionGaveUp
  }

  /**
   * Android refused the foreground service for `atEpoch`: report `failed` to JS, then stop that
   * connection, but only while it is still the current one (a newer `start` is left alone).
   * Order matters: `stop` reports `stopped`, which would hide the failure if it came first.
   */
  fun failIfEpoch(currentEpoch: Int, atEpoch: Int, reportFailed: () -> Unit, stop: () -> Unit): Boolean {
    if (currentEpoch != atEpoch) return false
    reportFailed()
    stop()
    return true
  }
}
