package expo.modules.remoteservice

import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.atomic.AtomicReference

/**
 * The bridge to JS (spec §9): `start`, `stop`, `reconnect`, `send`, `currentState`, and the events
 * `onFrame` and `onState`; the file functions `takeSharedFiles`, `deleteCacheFile`,
 * `saveToDownloads` and `openWith` (`FileBridge`).
 */
class RemoteServiceModule : Module() {
  /**
   * A share that reached the running activity (`onNewIntent` does not replace `activity.intent`).
   * Set on the main thread, taken on the async queue: one swap, so a share is taken once.
   */
  private val newShare = AtomicReference<Intent?>(null)
  private val takeLock = Any()

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val forward = object : RemoteConnection.Listener {
    override fun onState(kind: String, value: Int?) {
      sendEvent("onState", stateBody(kind, value))
    }

    override fun onFrame(json: String) {
      sendEvent("onFrame", mapOf("frame" to json))
    }
  }

  override fun definition() = ModuleDefinition {
    Name("RemoteService")
    Events("onFrame", "onState")

    OnCreate {
      RemoteNotifications.init(context)
      RemoteConnection.addListener(forward)
    }
    OnDestroy {
      RemoteConnection.removeListener(forward)
    }
    // Back in the foreground with the socket down: reconnect at once, backoff reset.
    OnActivityEntersForeground {
      RemoteConnection.reconnectNow()
    }
    OnNewIntent { intent ->
      if (FileBridge.isShare(intent)) newShare.set(intent)
    }

    // False: Android refused the foreground service, so no socket is kept (the state events say
    // `stopped`); JS shows it as no answer.
    Function("start") { url: String, token: String, protocolVersion: Int, appVersion: String ->
      // Connect first: it clears `gaveUp` and bumps the epoch, which a service starting late reads.
      RemoteConnection.start(ConnectionConfig(url, token, protocolVersion, appVersion))
      ServiceStart.launch(
        RemoteConnection.epoch,
        { ContextCompat.startForegroundService(context, Intent(context, RemoteService::class.java)) },
        { RemoteConnection.stopIfEpoch(it) }
      )
    }
    Function("stop") {
      RemoteConnection.stop()
      context.stopService(Intent(context, RemoteService::class.java))
    }
    // JS saw no `welcome`: drop a half-open socket and reconnect at once.
    Function("reconnect") { RemoteConnection.reconnectNow(true) }
    Function("send") { frameJson: String -> RemoteConnection.send(frameJson) }
    Function("currentState") {
      val (kind, value) = RemoteConnection.currentState()
      stateBody(kind, value)
    }

    // The share intent's streams, copied into `cacheDir/shared/` (over `FILE_MAX_BYTES`: no copy,
    // the real size); the intent is cleared, so a second call (or a recreated activity) gets none.
    // Async: a 50 MB copy on the JS thread would freeze the UI.
    AsyncFunction("takeSharedFiles") {
      // One take at a time: two calls must not both read the same intent before it is cleared.
      synchronized(takeLock) {
        val intent = newShare.getAndSet(null) ?: appContext.currentActivity?.intent
        if (intent == null || !FileBridge.isShare(intent)) return@AsyncFunction emptyList<Map<String, Any?>>()
        try {
          FileBridge.takeShared(context, intent)
        } finally {
          FileBridge.clear(intent)
          appContext.currentActivity?.intent?.let { if (FileBridge.isShare(it)) FileBridge.clear(it) }
        }
      }
    }
    Function("deleteCacheFile") { uri: String -> FileBridge.deleteCopy(context, uri) }
    AsyncFunction("saveToDownloads") { cacheUri: String, name: String, mime: String ->
      FileBridge.saveToDownloads(context, cacheUri, name, mime)
    }
    Function("openWith") { contentUri: String, mime: String ->
      FileBridge.openWith(appContext.currentActivity, contentUri, mime)
    }
    Function("exists") { contentUri: String -> FileBridge.exists(context, contentUri) }
  }

  private fun stateBody(kind: String, value: Int?): Map<String, Any?> = when (kind) {
    "closed" -> mapOf("kind" to kind, "code" to value)
    "upgradeRefused" -> mapOf("kind" to kind, "status" to value)
    else -> mapOf("kind" to kind)
  }
}
