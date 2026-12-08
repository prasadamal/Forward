import ExpoModulesCore
#if canImport(FoundationModels)
import FoundationModels
#endif

/// Answers from Apple's on-device Foundation Model (iOS 26+, Apple Intelligence on).
/// There is no network or cloud fallback in this module: when the model is not
/// available, `getStatusAsync` says so and JavaScript shows normal search results.
public class ForwardOnDeviceAIModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ForwardOnDeviceAI")

    AsyncFunction("getStatusAsync") { () -> String in
      #if canImport(FoundationModels)
      if #available(iOS 26.0, *) {
        switch SystemLanguageModel.default.availability {
        case .available:
          return "available"
        case .unavailable(.appleIntelligenceNotEnabled):
          return "disabled"
        case .unavailable(.modelNotReady):
          return "downloading"
        default:
          return "unsupported"
        }
      }
      #endif
      return "unsupported"
    }

    AsyncFunction("generateAsync") { (instructions: String, prompt: String) async throws -> String in
      #if canImport(FoundationModels)
      if #available(iOS 26.0, *) {
        guard SystemLanguageModel.default.isAvailable else { throw OnDeviceModelUnavailableException() }
        // A fresh session per question: nothing is remembered between searches.
        let session = LanguageModelSession(instructions: instructions)
        let response = try await session.respond(to: prompt)
        return response.content
      }
      #endif
      throw OnDeviceModelUnavailableException()
    }
  }
}

internal final class OnDeviceModelUnavailableException: Exception {
  override var reason: String {
    "This phone has no on-device AI model available."
  }
}
