import ExpoModulesCore
import UIKit

/// Copies passwords and card numbers so they stay on this iPhone (no Universal
/// Clipboard to a Mac or iPad) and expire on their own, even if Forward is closed.
public class ForwardSecureClipboardModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ForwardSecureClipboard")

    AsyncFunction("setSecretAsync") { (text: String, expiresInSeconds: Double) -> Bool in
      var options: [UIPasteboard.OptionsKey: Any] = [.localOnly: true]
      if expiresInSeconds > 0 {
        options[.expirationDate] = Date().addingTimeInterval(expiresInSeconds)
      }
      UIPasteboard.general.setItems([["public.utf8-plain-text": text]], options: options)
      return true
    }.runOnQueue(.main)

    AsyncFunction("clearAsync") { () -> Bool in
      UIPasteboard.general.items = []
      return true
    }.runOnQueue(.main)
  }
}
