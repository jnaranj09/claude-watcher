package expo.modules.remoteservice

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.file.Files

class SharedFilesTest {
  @Test
  fun copiesAWholeStreamUnderTheCap() {
    val out = ByteArrayOutputStream()
    val read = SharedFiles.copyCapped(ByteArrayInputStream(ByteArray(10) { it.toByte() }), out, 10)
    assertEquals(10L, read)
    assertEquals(10, out.size())
  }

  @Test
  fun stopsPastTheCapAndSaysSo() {
    val out = ByteArrayOutputStream()
    val read = SharedFiles.copyCapped(ByteArrayInputStream(ByteArray(200_000)), out, 100_000)
    assertTrue(read > 100_000)
    assertTrue(out.size() <= 100_000)
  }

  @Test
  fun theRealSizeIsTheProvidersWhenTheCopyStopped() {
    assertEquals(900L, SharedFiles.realSize(101, 900, 100))
    assertEquals(101L, SharedFiles.realSize(101, null, 100))
    assertEquals(50L, SharedFiles.realSize(50, 900, 100))
  }

  @Test
  fun safeNameDropsFoldersAndControlCharacters() {
    assertEquals("photo.jpg", SharedFiles.safeName("../../a/photo.jpg"))
    assertEquals("x.txt", SharedFiles.safeName("C:\\dir\\x.txt"))
    assertEquals("ab", SharedFiles.safeName("a\u0000b\n"))
    assertEquals("file", SharedFiles.safeName(null))
    assertEquals("file", SharedFiles.safeName(".."))
    assertEquals(FILE_NAME_MAX, SharedFiles.safeName("n".repeat(400)).length)
  }

  @Test
  fun isInsideRefusesEscapes() {
    val dir = Files.createTempDirectory("shared").toFile()
    assertTrue(SharedFiles.isInside(dir, File(dir, "a.txt")))
    assertFalse(SharedFiles.isInside(dir, File(dir, "../a.txt")))
    assertFalse(SharedFiles.isInside(dir, dir))
  }

  private val own = setOf("com.claudewatcher.remote.FileSystemFileProvider")
  private fun accepts(scheme: String?, authority: String?, userInfo: String? = null) =
    SharedFiles.acceptsShareStream(scheme, authority, userInfo) { it in own }

  @Test
  fun acceptsAnotherAppsContent() {
    assertTrue(accepts("content", "com.android.providers.media.documents"))
  }

  @Test
  fun refusesThisAppsOwnProvider() {
    assertFalse(accepts("content", "com.claudewatcher.remote.FileSystemFileProvider"))
  }

  @Test
  fun refusesAUserIdPrefixedOwnAuthority() {
    // ContentResolver drops `0@` and opens this app's own provider; the lookup by the full name misses.
    assertFalse(accepts("content", "0@com.claudewatcher.remote.FileSystemFileProvider", "0"))
    assertFalse(accepts("content", "0@com.claudewatcher.remote.FileSystemFileProvider"))
  }

  @Test
  fun refusesAnyUserInfo() {
    assertFalse(accepts("content", "com.android.providers.media.documents", "0"))
  }

  @Test
  fun refusesFileAndMissingAuthority() {
    assertFalse(accepts("file", null))
    assertFalse(accepts("file", ""))
    assertFalse(accepts("content", null))
  }
}
