package expo.modules.remoteservice

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

/**
 * The only notification path (`expo-notifications` is not used). An alert is a high-importance
 * notification; `VISIBILITY_PRIVATE` with a public version means a locked screen shows only
 * `Needs you`, not the session name; unlocked, it shows the title and the body (`AlertText`). Tapping it opens `claudewatcher://terminal/<terminalId>`.
 */
/** What an alert shows when the phone is unlocked (spec §7: the session name, then `body`: `Needs you`
 *  plus the pending tool), with `Needs you` standing in for a title or a body that came empty. The
 *  lock screen never sees this: its public version shows only `Needs you`. */
data class AlertText(val title: String, val text: String) {
  companion object {
    const val PUBLIC_TEXT = "Needs you"

    fun of(frame: AlertFrame): AlertText =
      AlertText(frame.title.ifEmpty { PUBLIC_TEXT }, frame.body.ifEmpty { PUBLIC_TEXT })
  }
}

object RemoteNotifications {
  const val STATUS_CHANNEL = "remote-status"
  const val ALERT_CHANNEL = "remote-alerts"
  const val STATUS_ID = 1
  private const val ALERT_TAG = "alert"
  private const val PUBLIC_TEXT = AlertText.PUBLIC_TEXT

  @Volatile private var appContext: Context? = null

  fun init(context: Context) {
    appContext = context.applicationContext
    val manager = context.getSystemService(NotificationManager::class.java) ?: return
    manager.createNotificationChannel(
      NotificationChannel(STATUS_CHANNEL, "Connection", NotificationManager.IMPORTANCE_LOW)
    )
    manager.createNotificationChannel(
      NotificationChannel(ALERT_CHANNEL, "Needs you", NotificationManager.IMPORTANCE_HIGH).apply {
        lockscreenVisibility = Notification.VISIBILITY_PRIVATE
      }
    )
  }

  fun statusNotification(context: Context): Notification =
    NotificationCompat.Builder(context, STATUS_CHANNEL)
      .setSmallIcon(R.drawable.ic_stat_remote)
      .setContentTitle("Connected to your desktop")
      .setOngoing(true)
      .setVisibility(NotificationCompat.VISIBILITY_SECRET)
      .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
      .build()

  @SuppressLint("MissingPermission") // checked below: `POST_NOTIFICATIONS` is asked by JS
  fun alert(frame: AlertFrame) {
    val context = appContext ?: return
    val manager = NotificationManagerCompat.from(context)
    if (!manager.areNotificationsEnabled()) return
    val open = Intent(Intent.ACTION_VIEW, Uri.parse("claudewatcher://terminal/${frame.terminalId}"))
      .setPackage(context.packageName)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    val tap = PendingIntent.getActivity(
      context,
      frame.terminalId.hashCode(),
      open,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
    val publicVersion = NotificationCompat.Builder(context, ALERT_CHANNEL)
      .setSmallIcon(R.drawable.ic_stat_remote)
      .setContentTitle(PUBLIC_TEXT)
      .build()
    val text = AlertText.of(frame)
    val notification = NotificationCompat.Builder(context, ALERT_CHANNEL)
      .setSmallIcon(R.drawable.ic_stat_remote)
      .setContentTitle(text.title)
      .setContentText(text.text)
      .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
      .setPublicVersion(publicVersion)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setCategory(NotificationCompat.CATEGORY_MESSAGE)
      .setAutoCancel(true)
      .setContentIntent(tap)
      .build()
    // One notification per terminal: a second alert for it replaces the first.
    // A tag keeps these ids apart from `STATUS_ID` (the service's own, untagged notification).
    manager.notify(ALERT_TAG, frame.terminalId.hashCode(), notification)
  }
}
