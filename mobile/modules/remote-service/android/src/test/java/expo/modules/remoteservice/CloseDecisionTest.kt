package expo.modules.remoteservice

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class CloseDecisionTest {
  @Test
  fun revokedAndVersionClosesStop() {
    assertTrue(CloseDecision.stopsAfterClose(4401))
    assertTrue(CloseDecision.stopsAfterClose(1008))
  }

  @Test
  fun otherClosesRetry() {
    listOf(1000, 1001, 1006, 1013).forEach { assertFalse("close $it", CloseDecision.stopsAfterClose(it)) }
  }

  @Test
  fun only401OnUpgradeStops() {
    assertTrue(CloseDecision.stopsAfterRefused(401))
    listOf(403, 404, 500, 502).forEach { assertFalse("HTTP $it", CloseDecision.stopsAfterRefused(it)) }
  }
}

class ReplyCodeTest {
  @Test
  fun echoesAValidCodeAndAnswers1000ToOnesThatCannotBeSent() {
    listOf(1000, 1001, 1008, 1013, 4401).forEach { assertEquals(it, CloseDecision.replyCode(it)) }
    listOf(1005, 1006, 1004, 1015, 999, 5000).forEach { assertEquals(1000, CloseDecision.replyCode(it)) }
  }
}
