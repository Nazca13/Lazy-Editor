package id.lazyeditor.app

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.Settings
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import app.tauri.annotation.InvokeArg
import java.io.File
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

/**
 * Projects live in <internal storage>/LazyEditor so they show up in the phone's file
 * manager and survive reinstalls. That needs "All files access" (Android 11+) or the
 * storage permission (Android 7–10). Rust (storage.rs) decides where projects go;
 * this plugin only reports and requests the permission.
 */
@InvokeArg
class InstallArgs {
  lateinit var path: String
}

@TauriPlugin
class StoragePlugin(private val activity: Activity) : Plugin(activity) {
  private fun granted(): Boolean =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      Environment.isExternalStorageManager()
    } else {
      ContextCompat.checkSelfPermission(activity, Manifest.permission.WRITE_EXTERNAL_STORAGE) ==
        PackageManager.PERMISSION_GRANTED
    }

  private fun snapshot(): JSObject {
    val ret = JSObject()
    ret.put("granted", granted())
    ret.put("root", Environment.getExternalStorageDirectory().absolutePath)
    return ret
  }

  @Command
  fun status(invoke: Invoke) {
    invoke.resolve(snapshot())
  }

  /** Opens the system screen for the permission; the app re-checks when it is resumed. */
  @Command
  fun request(invoke: Invoke) {
    if (!granted()) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        val app = Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:${activity.packageName}"))
        try {
          activity.startActivity(app)
        } catch (e: Exception) {
          // Some ROMs lack the per-app screen; the general list still works.
          activity.startActivity(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION))
        }
      } else {
        ActivityCompat.requestPermissions(
          activity,
          arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE, Manifest.permission.WRITE_EXTERNAL_STORAGE),
          4242,
        )
      }
    }
    invoke.resolve(snapshot())
  }

  /**
   * In-app update: opens Android's installer for the APK Rust downloaded into the app cache.
   * First time, "install unknown apps" must be allowed for LazyEditor: its settings screen
   * opens and the user taps Update again afterwards.
   */
  @Command
  fun installApk(invoke: Invoke) {
    val args = invoke.parseArgs(InstallArgs::class.java)
    val ret = JSObject()
    val file = File(args.path)
    if (!file.isFile) {
      invoke.reject("File pembaruan tidak ditemukan.")
      return
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !activity.packageManager.canRequestPackageInstalls()) {
      activity.startActivity(
        Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${activity.packageName}"))
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      )
      ret.put("started", false)
      ret.put("needsPermission", true)
      invoke.resolve(ret)
      return
    }
    val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", file)
    val intent = Intent(Intent.ACTION_VIEW)
      .setDataAndType(uri, "application/vnd.android.package-archive")
      .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
    activity.startActivity(intent)
    ret.put("started", true)
    ret.put("needsPermission", false)
    invoke.resolve(ret)
  }
}
