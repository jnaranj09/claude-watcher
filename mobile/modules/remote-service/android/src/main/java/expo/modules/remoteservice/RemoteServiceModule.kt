package expo.modules.remoteservice

import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** The bridge to JS (spec §9): `start`, `stop`, `reconnect`, `send`, `currentState`, and the events `onFrame` and `onState`. */
class RemoteServiceModule : Module() {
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
  }

  private fun stateBody(kind: String, value: Int?): Map<String, Any?> = when (kind) {
    "closed" -> mapOf("kind" to kind, "code" to value)
    "upgradeRefused" -> mapOf("kind" to kind, "status" to value)
    else -> mapOf("kind" to kind)
  }
}
