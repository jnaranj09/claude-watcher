package expo.modules.remoteservice

/**
 * Which connection epoch each `RemoteService` instance started with. `RemoteConnection` is
 * process-wide and every `start` bumps its epoch, so a service stops the connection only if the
 * connection is still the one it started with. The real re-pair order: 4401 arrives, the old service
 * `stopSelf`s, JS calls `start(new)` (epoch + 1), and only then does the old service's `onDestroy`
 * run; it must leave the new socket alone. A connection that gave up before `onStartCommand` ran must
 * still stop the service.
 */
class ServiceLifecycle {
  private val epochs = HashMap<Any, Int>()

  /** `onStartCommand` at connection epoch `epoch`. True: the connection already gave up, stop the service. */
  @Synchronized
  fun onStart(service: Any, epoch: Int, connectionGaveUp: Boolean): Boolean {
    epochs[service] = epoch
    return connectionGaveUp
  }

  /** `onDestroy`: true only when the connection is still at the epoch this service started with. */
  @Synchronized
  fun onDestroy(service: Any, currentEpoch: Int): Boolean {
    val started = epochs.remove(service) ?: return false
    return started == currentEpoch
  }
}
