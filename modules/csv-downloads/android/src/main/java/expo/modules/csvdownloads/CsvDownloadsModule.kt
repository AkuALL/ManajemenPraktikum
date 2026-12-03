package expo.modules.csvdownloads

import android.content.ContentValues
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class CsvDownloadsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("CsvDownloads")

    AsyncFunction("saveAsync") { name: String, content: String ->
      check(Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q)
      require(name.endsWith(".csv", ignoreCase = true) && '/' !in name && '\\' !in name)

      val resolver = checkNotNull(appContext.reactContext).contentResolver
      val values = ContentValues().apply {
        put(MediaStore.MediaColumns.DISPLAY_NAME, name)
        put(MediaStore.MediaColumns.MIME_TYPE, "text/csv")
        put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
        put(MediaStore.MediaColumns.IS_PENDING, 1)
      }
      val collection = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
      val uri = checkNotNull(resolver.insert(collection, values))

      try {
        checkNotNull(resolver.openOutputStream(uri)).bufferedWriter(Charsets.UTF_8).use { writer ->
          writer.write(content)
        }
        val published = ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }
        check(resolver.update(uri, published, null, null) == 1)
      } catch (error: Exception) {
        runCatching { resolver.delete(uri, null, null) }
        throw error
      }
    }
  }
}
