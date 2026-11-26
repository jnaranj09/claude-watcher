package expo.modules.remoteservice

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ServiceLifecycleTest {
  @Test
  fun aServiceStopsTheConnectionItStartedWith() {
    val life = ServiceLifecycle()
    val s = Any()
    life.onStart(s, 1, false)
    assertTrue(life.onDestroy(s, 1))
    assertFalse(life.onDestroy(s, 1)) // once
  }

  @Test
  fun aConnectionThatGaveUpBeforeStartStopsTheServiceAtOnce() {
    val life = ServiceLifecycle()
    assertTrue(life.onStart(Any(), 1, true))
    assertFalse(life.onStart(Any(), 2, false))
  }

  /** The real order: start(new) bumps the epoch, then the OLD service is destroyed, then the new one starts. */
  @Test
  fun rePairKeepsTheNewSocketWhenTheOldServiceIsDestroyedLate() {
    val life = ServiceLifecycle()
    val old = Any()
    val fresh = Any()
    life.onStart(old, 1, false)
    assertFalse("old destroyed after start(new) must not stop the new socket", life.onDestroy(old, 2))
    assertFalse(life.onStart(fresh, 2, false))
    assertTrue(life.onDestroy(fresh, 2))
  }

  @Test
  fun aServiceThatNeverStartedStopsNothing() {
    assertFalse(ServiceLifecycle().onDestroy(Any(), 1))
  }
}

class ServiceStartTest {
  @Test
  fun aStartedServiceStopsNothing() {
    val stopped = mutableListOf<Int>()
    assertTrue(ServiceStart.launch(3, { }, { stopped.add(it) }))
    assertEquals(emptyList<Int>(), stopped)
  }

  @Test
  fun aRefusedStartStopsThatEpochAndReportsFalse() {
    val stopped = mutableListOf<Int>()
    val ok = ServiceStart.launch(3, { throw IllegalStateException("not allowed") }, { stopped.add(it) })
    assertFalse(ok)
    assertEquals(listOf(3), stopped)
  }

  // `startForeground` inside `onStartCommand` throws SecurityException when the type's permission is
  // missing (Android 14+), and IllegalStateException when the app is not allowed to start one from
  // the background (Android 12+): neither may escape the service.
  @Test
  fun aStartForegroundThatThrowsASecurityExceptionIsCaughtToo() {
    val stopped = mutableListOf<Int>()
    val ok = ServiceStart.launch(5, { throw SecurityException("missing FOREGROUND_SERVICE_SPECIAL_USE") }, { stopped.add(it) })
    assertFalse(ok)
    assertEquals(listOf(5), stopped)
  }
}

class OnStartCommandTest {
  @Test
  fun aServiceThatPromotesItselfKeepsRunning() {
    val failed = mutableListOf<Int>()
    assertTrue(ServiceStart.onStartCommand(4, false, { }, { failed.add(it) }))
    assertEquals(emptyList<Int>(), failed)
  }

  // The wrap `RemoteService.onStartCommand` relies on: a throwing `startForeground` must neither
  // escape (it would crash the process) nor leave the service running with no connection.
  @Test
  fun aStartForegroundThatThrowsFailsThatEpochAndStopsTheService() {
    val failed = mutableListOf<Int>()
    assertFalse(ServiceStart.onStartCommand(4, false, { throw SecurityException("no permission") }, { failed.add(it) }))
    assertEquals(listOf(4), failed)
  }

  @Test
  fun aConnectionThatGaveUpBeforeTheStartStopsTheServiceWithoutAFailure() {
    val failed = mutableListOf<Int>()
    assertFalse(ServiceStart.onStartCommand(4, true, { }, { failed.add(it) }))
    assertEquals(emptyList<Int>(), failed)
  }
}

class FailIfEpochTest {
  @Test
  fun theCurrentEpochReportsFailedThenStops() {
    val order = mutableListOf<String>()
    assertTrue(ServiceStart.failIfEpoch(7, 7, { order.add("failed") }, { order.add("stop") }))
    assertEquals(listOf("failed", "stop"), order)
  }

  @Test
  fun aStaleEpochLeavesTheNewerConnectionAlone() {
    val order = mutableListOf<String>()
    assertFalse(ServiceStart.failIfEpoch(8, 7, { order.add("failed") }, { order.add("stop") }))
    assertEquals(emptyList<String>(), order)
  }
}
