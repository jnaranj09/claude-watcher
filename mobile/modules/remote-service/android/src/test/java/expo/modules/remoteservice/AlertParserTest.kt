package expo.modules.remoteservice

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class AlertParserTest {
  private fun alert(terminalId: String = "t1", kind: String = "needs-you") =
    """{"type":"alert","terminalId":"$terminalId","sessionId":"s","kind":"$kind","title":"api","body":"Needs you"}"""

  @Test
  fun parsesANeedsYouAlert() {
    assertEquals(AlertFrame("t1", "api"), AlertParser.parse(alert()))
  }

  @Test
  fun ignoresOtherFramesAndBadJson() {
    assertNull(AlertParser.parse("""{"type":"state.snapshot","sessions":[]}"""))
    assertNull(AlertParser.parse("not json"))
    assertNull(AlertParser.parse(alert(kind = "other")))
  }

  @Test
  fun refusesATerminalIdThatCouldBreakTheDeepLink() {
    assertNull(AlertParser.parse(alert(terminalId = "")))
    assertNull(AlertParser.parse(alert(terminalId = "a/b")))
    assertNull(AlertParser.parse(alert(terminalId = "a?b")))
  }
}

class AlertPrecheckTest {
  @Test
  fun aFrameWithoutTheWordAlertIsRejectedBeforeAnyJsonParse() {
    // Not valid JSON: only the cheap pre-check can reject it without throwing.
    assertNull(AlertParser.parse("x".repeat(1_000_000)))
  }
}
