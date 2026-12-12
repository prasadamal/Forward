package expo.modules.forwardtextreader

import android.graphics.BitmapFactory
import android.util.Base64
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Reads the words and QR codes in a picture, on the phone, with Google ML Kit's
 * bundled models. The picture is handed over as base64 bytes (already decrypted
 * in memory by the vault), so no plain copy is ever written to disk.
 */
class ForwardTextReaderModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ForwardTextReader")

    // Expo runs async functions off the main thread, so waiting on ML Kit here is fine.
    AsyncFunction("readAsync") { base64: String ->
      val bytes = Base64.decode(base64, Base64.DEFAULT)
      val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
        ?: throw CodedException("ERR_IMAGE", "The picture could not be opened", null)
      val image = InputImage.fromBitmap(bitmap, 0)
      val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
      val scanner = BarcodeScanning.getClient(
        BarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build()
      )
      try {
        val text = Tasks.await(recognizer.process(image))
        val codes = try {
          Tasks.await(scanner.process(image)).mapNotNull { it.rawValue }
        } catch (e: Exception) {
          emptyList<String>()
        }
        mapOf("text" to text.text, "codes" to codes)
      } finally {
        recognizer.close()
        scanner.close()
        bitmap.recycle()
      }
    }
  }
}
