package id.lazyeditor.app

import android.graphics.Color
import android.os.Bundle
import android.util.Log
import android.view.View
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import java.io.File

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    // Dark bars with light icons match every LazyEditor theme's title bar.
    enableEdgeToEdge(
      statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
      navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
    )
    super.onCreate(savedInstanceState)
    // Edge-to-edge draws behind the status bar, navigation bar, notch and soft
    // keyboard; pad the WebView container so no UI ever sits underneath them.
    val content = findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val types = WindowInsetsCompat.Type.systemBars() or
        WindowInsetsCompat.Type.displayCutout() or
        WindowInsetsCompat.Type.ime()
      val bars = insets.getInsets(types)
      view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      WindowInsetsCompat.CONSUMED
    }
    Thread(::installJavaToolchain, "java-toolchain").start()
  }

  /**
   * The Java toolchain (ECJ, D8, JDK stubs) ships in assets/java. Rust runs it with
   * ART's dalvikvm, which needs plain, read-only files: copy them to
   * <dataDir>/runtimes/java-android once per toolchain version.
   */
  private fun installJavaToolchain() {
    try {
      val version = assets.open("java/VERSION").bufferedReader().use { it.readText().trim() }
      val runtimes = File(applicationInfo.dataDir, "runtimes")
      val dir = File(runtimes, "java-android")
      if (File(dir, "VERSION").takeIf { it.isFile }?.readText()?.trim() == version) return
      val staging = File(runtimes, ".java-android-staging")
      staging.deleteRecursively()
      staging.mkdirs()
      for (name in assets.list("java").orEmpty()) {
        val file = File(staging, name)
        assets.open("java/$name").use { input -> file.outputStream().use { input.copyTo(it) } }
        file.setReadOnly()
      }
      dir.deleteRecursively()
      if (!staging.renameTo(dir)) Log.e("LazyEditor", "could not move the Java toolchain into $dir")
    } catch (e: Exception) {
      // Java Run then reports "Java belum siap"; the next launch tries again.
      Log.e("LazyEditor", "Java toolchain install failed", e)
    }
  }
}
