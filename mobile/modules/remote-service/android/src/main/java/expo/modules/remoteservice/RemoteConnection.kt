package expo.modules.remoteservice

import android.os.Handler
import android.os.Looper
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import java.util.concurrent.TimeUnit

data class ConnectionConfig(
  val url: String,
  val token: String,
  val protocolVersion: Int,
  val appVersion: String
)

/**
 * The phone's one WebSocket (spec §9). A process singleton: the foreground service keeps the
 * process alive, the Expo module lends it to JS while JS runs.
 *
 * KEEPALIVE: none here. Main pings every 20 s; OkHttp answers on its reader thread, which works while
 * the CPU sleeps. `pingInterval` stays 0 and there is no timer: a phone-side timer stops in Doze
 * (step 5a dry run, 2026-11-26). The device token goes in the `Authorization` header, never the URL.
 *
 * Every state is reported as a raw fact (`connecting`, `open`, `closed <code>`, `upgradeRefused
 * <status>`, `failed`, `badUrl`, `stopped`); JS maps them to screens. Native only decides whether to retry
 * (`CloseDecision`). Alerts are shown natively and never queued or replayed.
 */
object RemoteConnection {
  interface Listener {
    fun onState(kind: String, value: Int?)
    fun onFrame(json: String)
  }

  private const val CONNECT_TIMEOUT_MS = 15_000L

  private val http = OkHttpClient.Builder()
    .connectTimeout(CONNECT_TIMEOUT_MS, TimeUnit.MILLISECONDS)
    .readTimeout(0, TimeUnit.MILLISECONDS) // no read deadline: main's ping is the only liveness
    .pingInterval(0, TimeUnit.MILLISECONDS) // OkHttp sends no ping; it only answers main's
    .build()
  private val main = Handler(Looper.getMainLooper())
  private val backoff = Backoff()
  private val lock = Any()

  private var config: ConnectionConfig? = null
  private var socket: WebSocket? = null
  private var generation = 0
  private var retry: Runnable? = null
  @Volatile private var open = false
  @Volatile private var lastState: Pair<String, Int?> = "stopped" to null
  private val listeners = LinkedHashSet<Listener>()

  /** Called once when native gives up (revoked, version mismatch, a URL OkHttp refuses): the service stops itself. */
  @Volatile var onGaveUp: (() -> Unit)? = null

  /** Bumped by every `start`: a service or a failed service start acts only on the epoch it began with. */
  @Volatile var epoch = 0
    private set

  /** True from a give-up until the next `start`: a service that starts late must still stop. */
  @Volatile var gaveUp = false
    private set

  fun addListener(l: Listener) = synchronized(lock) { listeners.add(l) }
  fun removeListener(l: Listener) = synchronized(lock) { listeners.remove(l) }
  fun currentState(): Pair<String, Int?> = lastState
  fun isOpen(): Boolean = open

  /** Connect with `next`. Idempotent: the same config on a live or connecting socket changes nothing. */
  fun start(next: ConnectionConfig) {
    synchronized(lock) {
      val same = config == next && (socket != null || retry != null)
      config = next
      epoch++
      gaveUp = false
      if (same) return
      backoff.reset()
      connectLocked()
    }
  }

  /** `stop`, but only while the connection is still the one `atEpoch` started. */
  fun stopIfEpoch(atEpoch: Int) {
    synchronized(lock) { if (epoch == atEpoch) stop() }
  }

  /**
   * Android refused the foreground service that was meant to keep this epoch's connection alive:
   * tell JS (`failed`, shown as no answer, retried when the app is next in the foreground), then
   * stop that connection. A newer `start` is left alone.
   */
  fun failIfEpoch(atEpoch: Int) {
    synchronized(lock) {
      ServiceStart.failIfEpoch(epoch, atEpoch, { emitLocked("failed", null) }, { stop() })
    }
  }

  fun stop() {
    synchronized(lock) {
      config = null
      teardownLocked()
      emitLocked("stopped", null)
    }
  }

  /**
   * Retry at once with the backoff reset. Not forced (the app came to the foreground): only with the
   * socket down. Forced (JS saw no `welcome`): also over a half-open socket.
   */
  fun reconnectNow(force: Boolean = false) {
    synchronized(lock) {
      if (config == null) return
      if (!force && (open || socket != null && lastState.first == "connecting")) return
      backoff.reset()
      connectLocked()
    }
  }

  fun send(text: String): Boolean = synchronized(lock) { open && socket?.send(text) == true }

  private fun teardownLocked() {
    generation++
    retry?.let { main.removeCallbacks(it) }
    retry = null
    socket?.cancel()
    socket = null
    open = false
  }

  private fun connectLocked() {
    val cfg = config ?: return
    teardownLocked()
    val mine = generation
    emitLocked("connecting", null)
    val request = try {
      Request.Builder().url(cfg.url).header("Authorization", "Bearer ${cfg.token}").build()
    } catch (_: IllegalArgumentException) {
      // A URL OkHttp refuses never gets better: report `badUrl` (JS shows `badAddress`) and stop, do
      // not retry for ever.
      ended("badUrl", null, true)
      return
    }
    socket = http.newWebSocket(request, object : WebSocketListener() {
      override fun onOpen(webSocket: WebSocket, response: Response) {
        synchronized(lock) {
          if (mine != generation) return
          open = true
          backoff.reset()
          emitLocked("open", null)
          // Greet here too: alerts only reach a greeted socket, and JS may not be running. JS sends
          // its own hello when it runs (a repeated hello only gets a fresh snapshot).
          webSocket.send(
            """{"type":"hello","protocolVersion":${cfg.protocolVersion},"appVersion":${quote(cfg.appVersion)}}"""
          )
        }
      }

      override fun onMessage(webSocket: WebSocket, text: String) {
        val snapshot = synchronized(lock) {
          if (mine != generation) return
          listeners.toList()
        }
        AlertParser.parse(text)?.let { RemoteNotifications.alert(it) }
        snapshot.forEach { it.onFrame(text) }
      }

      override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
        synchronized(lock) {
          if (mine != generation) return
          ended("closed", code, CloseDecision.stopsAfterClose(code))
        }
      }

      // The peer closing first: answer it, then `onClosed` follows.
      override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
        webSocket.close(CloseDecision.replyCode(code), null)
      }

      override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
        synchronized(lock) {
          if (mine != generation) return
          if (response != null) {
            ended("upgradeRefused", response.code, CloseDecision.stopsAfterRefused(response.code))
          } else {
            ended("failed", null, false)
          }
        }
      }
    })
  }

  /** The socket is gone: report it, then retry with the backoff or give up. Holds `lock`. */
  private fun ended(kind: String, value: Int?, giveUp: Boolean) {
    open = false
    socket = null
    emitLocked(kind, value)
    if (giveUp) {
      gaveUp = true
      config = null
      generation++
      emitLocked("stopped", null)
      onGaveUp?.invoke()
      return
    }
    val mine = generation
    val task = Runnable { synchronized(lock) { if (mine == generation) { retry = null; connectLocked() } } }
    retry = task
    main.postDelayed(task, backoff.next())
  }

  private fun emitLocked(kind: String, value: Int?) {
    lastState = kind to value
    val snapshot = listeners.toList()
    snapshot.forEach { it.onState(kind, value) }
  }

  private fun quote(s: String): String = org.json.JSONObject.quote(s)
}
