package expo.modules.forwardsecureclipboard

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.os.Build
import android.os.PersistableBundle
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Copies passwords and card numbers marked as sensitive, so Android 13+ hides
 * them in the "copied" preview and keyboards don't offer them as suggestions.
 */
class ForwardSecureClipboardModule : Module() {
  private val clipboard: ClipboardManager?
    get() = appContext.reactContext?.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager

  override fun definition() = ModuleDefinition {
    Name("ForwardSecureClipboard")

    AsyncFunction("setSecretAsync") { text: String, _: Double ->
      val cb = clipboard ?: return@AsyncFunction false
      val clip = ClipData.newPlainText("Forward", text)
      val extras = PersistableBundle()
      // ClipDescription.EXTRA_IS_SENSITIVE (API 33); older versions ignore it.
      extras.putBoolean("android.content.extra.IS_SENSITIVE", true)
      clip.description.extras = extras
      cb.setPrimaryClip(clip)
      true
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("clearAsync") {
      val cb = clipboard ?: return@AsyncFunction false
      if (Build.VERSION.SDK_INT >= 28) cb.clearPrimaryClip() else cb.setPrimaryClip(ClipData.newPlainText("", ""))
      true
    }.runOnQueue(Queues.MAIN)
  }
}
