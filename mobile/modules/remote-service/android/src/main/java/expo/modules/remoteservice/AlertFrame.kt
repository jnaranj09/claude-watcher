package expo.modules.remoteservice

import org.json.JSONException
import org.json.JSONObject

/** The part of an `alert` frame the notification needs. Native has no Zod: it checks by hand. */
data class AlertFrame(val terminalId: String, val title: String, val body: String)

object AlertParser {
  private const val MAX_FIELD = 200

  /** An `alert` frame ({type:'alert', kind:'needs-you', terminalId, title, body}) or null for anything else. */
  fun parse(json: String): AlertFrame? {
    // Cheap pre-check: every frame passes here, a 1 MB snapshot included, and almost none is an alert.
    if (!json.contains("\"alert\"")) return null
    val obj = try { JSONObject(json) } catch (_: JSONException) { return null }
    if (obj.optString("type") != "alert" || obj.optString("kind") != "needs-you") return null
    val terminalId = obj.optString("terminalId")
    if (terminalId.isEmpty() || terminalId.length > MAX_FIELD) return null
    // Not `optString(..., "")`-trusted for the id of a deep link: it must be a plain path segment.
    if (terminalId.any { it == '/' || it == '?' || it == '#' || it.isWhitespace() }) return null
    return AlertFrame(
      terminalId,
      obj.optString("title").take(MAX_FIELD),
      obj.optString("body").take(MAX_FIELD)
    )
  }
}
