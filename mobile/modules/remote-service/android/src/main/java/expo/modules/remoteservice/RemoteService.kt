package expo.modules.remoteservice

import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.ServiceCompat

/**
 * Foreground service of type `specialUse` (spec §9): it keeps the process, and so the socket in
 * `RemoteConnection`, alive. It holds no wake lock and no timer. Not sticky: a killed process is
 * not restarted blind (the token lives only in memory); the app starts it again when opened.
 */
class RemoteService : Service() {
  private companion object {
    // `RemoteConnection` is process-wide: only the live service instance may stop it.
    val lifecycle = ServiceLifecycle()
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    RemoteNotifications.init(this)
    val type = if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0
    // `startForeground` can throw on Android 12+ (not allowed from the background) and 14+ (a type
    // without its permission). Uncaught it crashes the process; instead the epoch's connection is
    // stopped and JS is told (`failed`), like a refused `startForegroundService`.
    val keep = ServiceStart.onStartCommand(
      RemoteConnection.epoch,
      RemoteConnection.gaveUp,
      { ServiceCompat.startForeground(this, RemoteNotifications.STATUS_ID, RemoteNotifications.statusNotification(this), type) },
      { RemoteConnection.failIfEpoch(it) }
    )
    RemoteConnection.onGaveUp = { stopSelf() }
    // Refused, or gave up before this ran (re-pair, revoke): nothing to keep alive.
    if (lifecycle.onStart(this, RemoteConnection.epoch, !keep)) stopSelf()
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    // Only while the connection is still the one this instance started with (a re-pair has a newer one).
    val epoch = RemoteConnection.epoch
    if (lifecycle.onDestroy(this, epoch)) {
      RemoteConnection.onGaveUp = null
      RemoteConnection.stopIfEpoch(epoch)
    }
    super.onDestroy()
  }
}
