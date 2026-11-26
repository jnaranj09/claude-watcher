package expo.modules.remoteservice

/**
 * Starting the foreground service can be refused (Android 12+: `ForegroundServiceStartNotAllowedException`,
 * a missing permission). A socket with no foreground service would be killed with the process in the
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
}
