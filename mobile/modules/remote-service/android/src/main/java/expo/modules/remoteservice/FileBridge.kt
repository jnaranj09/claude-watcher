package expo.modules.remoteservice

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.util.Log
import androidx.core.content.IntentCompat
import expo.modules.kotlin.exception.CodedException
import java.io.File
import java.util.UUID

/**
 * The file functions of the bridge: the share intent's streams copied into `cacheDir/shared/`,
 * a copy's removal, the save into Downloads and Android's open chooser. Logs carry `code=` only:
 * never a path, a name or a size.
 */
internal object FileBridge {
  private const val TAG = "RemoteService"
  private const val SHARED_DIR = "shared"

  fun isShare(intent: Intent?): Boolean =
    intent?.action == Intent.ACTION_SEND || intent?.action == Intent.ACTION_SEND_MULTIPLE

  /** Copies every stream of a share [intent] (blocking IO: called off the JS thread); the caller clears the intent afterwards. */
  fun takeShared(context: Context, intent: Intent): List<Map<String, Any?>> =
    streams(intent).mapNotNull { copyOne(context, it, intent.type) }

  /** Takes the intent's streams away, so it is not handled twice (a recreated activity reads the same intent). */
  fun clear(intent: Intent) {
    intent.action = null
    intent.removeExtra(Intent.EXTRA_STREAM)
    intent.clipData = null
  }

  fun sharedDir(context: Context): File = File(context.cacheDir, SHARED_DIR)

  /** Removes one copy; anything outside `cacheDir/shared/` is left alone. */
  fun deleteCopy(context: Context, uri: String) {
    val file = fileOf(uri) ?: return
    if (SharedFiles.isInside(sharedDir(context), file) && !file.delete() && file.exists()) {
      Log.w(TAG, "code=shared_delete_failed")
    }
  }

  /** Copies a file under `cacheDir` into Downloads; returns the new `content://` URI. */
  fun saveToDownloads(context: Context, cacheUri: String, name: String, mime: String): String {
    // MediaStore Downloads exists from Android 10; below it a save would need storage permission.
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
      throw CodedException("ERR_DOWNLOADS_UNSUPPORTED", "Saving to Downloads needs Android 10 or later", null)
    }
    val source = fileOf(cacheUri)?.takeIf { SharedFiles.isInside(context.cacheDir, it) && it.isFile }
      ?: throw CodedException("ERR_NOT_IN_CACHE", "The file is not in the app's cache", null)
    val resolver = context.contentResolver
    val pending = ContentValues().apply {
      put(MediaStore.MediaColumns.DISPLAY_NAME, SharedFiles.safeName(name))
      put(MediaStore.MediaColumns.MIME_TYPE, mime)
      put(MediaStore.MediaColumns.IS_PENDING, 1)
    }
    val target = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, pending)
      ?: throw CodedException("ERR_SAVE_FAILED", "Could not save to Downloads", null)
    try {
      val output = resolver.openOutputStream(target) ?: throw IllegalStateException("no output")
      output.use { out -> source.inputStream().use { it.copyTo(out) } }
      val published = resolver.update(target, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
      // Still pending: the file would stay hidden from every other app.
      if (published == 0) throw IllegalStateException("not published")
    } catch (e: Exception) {
      // The coded exception below is what JS gets, whether or not the clean-up works.
      runCatching { resolver.delete(target, null, null) }
      Log.w(TAG, "code=save_to_downloads_failed")
      // No cause: its message can name the path.
      throw CodedException("ERR_SAVE_FAILED", "Could not save to Downloads", null)
    }
    return target.toString()
  }

  /**
   * Android's chooser for `ACTION_VIEW` with a read grant. False only for a URI that is not
   * `content://`, or when the chooser activity could not start; with no app for the type, the
   * chooser itself says "No apps can perform this action".
   */
  fun openWith(activity: Activity?, contentUri: String, mime: String): Boolean {
    val uri = Uri.parse(contentUri)
    if (activity == null || uri.scheme != "content") return false
    val view = Intent(Intent.ACTION_VIEW)
      .setDataAndType(uri, mime)
      .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    // The chooser passes the grant on through the ClipData.
    view.clipData = ClipData.newRawUri(null, uri)
    return try {
      activity.startActivity(Intent.createChooser(view, null).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
      true
    } catch (e: ActivityNotFoundException) {
      Log.w(TAG, "code=open_with_failed")
      false
    }
  }

  /**
   * Whether a Downloads entry this app saved is still there: a file manager can delete it, and
   * MediaStore then has no row for the URI. True when it cannot tell (Open still tries).
   */
  fun exists(context: Context, contentUri: String): Boolean {
    val uri = Uri.parse(contentUri)
    if (uri.scheme != "content") return false
    return try {
      context.contentResolver
        .query(uri, arrayOf(MediaStore.MediaColumns._ID), null, null, null)
        ?.use { it.moveToFirst() }
        ?: true
    } catch (e: Exception) {
      Log.w(TAG, "code=exists_check_failed")
      true
    }
  }

  private fun fileOf(uri: String): File? {
    val parsed = Uri.parse(uri)
    if (parsed.scheme != "file") return null
    return parsed.path?.let { File(it) }
  }

  private fun streams(intent: Intent): List<Uri> {
    val listed = when (intent.action) {
      Intent.ACTION_SEND ->
        listOfNotNull(IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java))
      Intent.ACTION_SEND_MULTIPLE ->
        IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri::class.java).orEmpty()
      else -> emptyList()
    }
    if (listed.isNotEmpty()) return listed.distinct()
    // Some apps put the streams only in the ClipData.
    val clip = intent.clipData ?: return emptyList()
    return (0 until clip.itemCount).mapNotNull { clip.getItemAt(it).uri }.distinct()
  }

  /** One stream into `cacheDir/shared/`; null when it cannot be read (logged by code). */
  private fun copyOne(context: Context, uri: Uri, intentMime: String?): Map<String, Any?>? {
    // Only another app's content (`SharedFiles.acceptsShareStream` says why).
    if (!SharedFiles.acceptsShareStream(uri.scheme, uri.authority, uri.userInfo) { isOwnProvider(context, it) }) {
      Log.w(TAG, "code=share_stream_refused")
      return null
    }
    val resolver = context.contentResolver
    var copy: File? = null
    return try {
      var displayName: String? = null
      var providerSize: Long? = null
      resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
        if (c.moveToFirst()) {
          val nameAt = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
          val sizeAt = c.getColumnIndex(OpenableColumns.SIZE)
          if (nameAt >= 0 && !c.isNull(nameAt)) displayName = c.getString(nameAt)
          if (sizeAt >= 0 && !c.isNull(sizeAt)) providerSize = c.getLong(sizeAt)
        }
      }
      val name = SharedFiles.safeName(displayName ?: uri.lastPathSegment)
      val dir = sharedDir(context).apply { mkdirs() }
      val file = File(dir, "${UUID.randomUUID()}-$name").also { copy = it }
      val input = resolver.openInputStream(uri) ?: throw IllegalStateException("no input")
      val read = input.use { inp -> file.outputStream().use { out -> SharedFiles.copyCapped(inp, out) } }
      // Too large: no copy is kept; the size alone lets the screen say so.
      if (read > FILE_MAX_BYTES) file.delete()
      mapOf(
        "uri" to Uri.fromFile(file).toString(),
        "name" to name,
        "size" to SharedFiles.realSize(read, providerSize),
        "mime" to (resolver.getType(uri) ?: intentMime?.takeIf { !it.contains('*') })
      )
    } catch (e: Exception) {
      copy?.delete()
      Log.w(TAG, "code=share_copy_failed")
      null
    }
  }

  private fun isOwnProvider(context: Context, authority: String): Boolean =
    context.packageManager.resolveContentProvider(authority, 0)?.packageName == context.packageName
}
