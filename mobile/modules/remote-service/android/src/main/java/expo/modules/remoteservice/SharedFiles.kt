package expo.modules.remoteservice

import java.io.File
import java.io.InputStream
import java.io.OutputStream

/** The size cap both ways: `FILE_MAX_BYTES` in `src/shared/remote/files.ts` (a phone test checks they match). */
const val FILE_MAX_BYTES = 50L * 1024 * 1024

/** The longest file name: `FILE_NAME_MAX` in `src/shared/remote/files.ts`. */
const val FILE_NAME_MAX = 255

/** The plain parts of the share-intent copy (JVM-tested; no Android types). */
object SharedFiles {
  private const val BUFFER_BYTES = 64 * 1024

  /**
   * Copies [input] to [output] until the end, or until more than [max] bytes were read: then it
   * stops (the copy is incomplete and is to be deleted). Returns the bytes read, which is over
   * [max] exactly when the copy stopped early.
   */
  fun copyCapped(input: InputStream, output: OutputStream, max: Long = FILE_MAX_BYTES): Long {
    val buffer = ByteArray(BUFFER_BYTES)
    var total = 0L
    while (true) {
      val n = input.read(buffer)
      if (n < 0) return total
      total += n
      if (total > max) return total
      output.write(buffer, 0, n)
    }
  }

  /** The size the JS side sees: the stream's bytes, or the provider's figure when the copy stopped early and it is larger. */
  fun realSize(bytesRead: Long, providerSize: Long?, max: Long = FILE_MAX_BYTES): Long =
    if (bytesRead > max && providerSize != null && providerSize > bytesRead) providerSize else bytesRead

  /** A provider's display name as one plain file name: no folders, no control characters, at most [FILE_NAME_MAX] characters. */
  fun safeName(raw: String?): String {
    val base = (raw ?: "").substringAfterLast('/').substringAfterLast('\\')
    val clean = base.filter { !it.isISOControl() }.trim().take(FILE_NAME_MAX)
    return if (clean.isEmpty() || clean == "." || clean == "..") "file" else clean
  }

  /**
   * True when a shared stream may be copied: only `content://` from another app. A `file://`
   * stream, or one from this app's own providers, could hand this app's private files (the device
   * token) to an upload. Any user part is refused: ContentResolver drops a `0@` prefix and opens
   * the provider after it, which a lookup of the full authority would miss.
   */
  fun acceptsShareStream(
    scheme: String?,
    authority: String?,
    userInfo: String?,
    isOwnAuthority: (String) -> Boolean
  ): Boolean {
    if (scheme != "content" || authority.isNullOrEmpty()) return false
    if (userInfo != null || authority.contains('@')) return false
    return !isOwnAuthority(authority)
  }

  /** True when [target] resolves to a file inside [dir] (never [dir] itself; `..` and links resolved). */
  fun isInside(dir: File, target: File): Boolean {
    val root = dir.canonicalPath + File.separator
    return target.canonicalPath.startsWith(root)
  }
}
