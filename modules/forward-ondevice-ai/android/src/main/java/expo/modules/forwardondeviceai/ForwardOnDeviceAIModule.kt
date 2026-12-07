package expo.modules.forwardondeviceai

import com.google.mlkit.genai.common.FeatureStatus
import com.google.mlkit.genai.prompt.Generation
import com.google.mlkit.genai.prompt.GenerativeModel
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Answers from Gemini Nano, the on-device model that Android's AICore provides on
 * supported phones (ML Kit GenAI Prompt API). There is no cloud fallback here: when
 * the model isn't on the phone, getStatusAsync says so and JavaScript shows normal
 * search results. This module never downloads the model itself.
 */
class ForwardOnDeviceAIModule : Module() {
  private var model: GenerativeModel? = null

  private fun client(): GenerativeModel = model ?: Generation.getClient().also { model = it }

  override fun definition() = ModuleDefinition {
    Name("ForwardOnDeviceAI")

    AsyncFunction("getStatusAsync") Coroutine { ->
      try {
        when (client().checkStatus()) {
          FeatureStatus.AVAILABLE -> "available"
          FeatureStatus.DOWNLOADABLE, FeatureStatus.DOWNLOADING -> "downloading"
          else -> "unsupported"
        }
      } catch (e: Exception) {
        "unsupported"
      }
    }

    AsyncFunction("generateAsync") Coroutine { instructions: String, prompt: String ->
      val m = client()
      if (m.checkStatus() != FeatureStatus.AVAILABLE) {
        throw CodedException("ERR_ON_DEVICE_AI_UNAVAILABLE", "This phone has no on-device AI model available.", null)
      }
      // Instructions go first in the prompt; nothing is kept between searches.
      val response = m.generateContent("$instructions\n\n$prompt")
      response.candidates.firstOrNull()?.text ?: ""
    }

    OnDestroy {
      model?.close()
      model = null
    }
  }
}
