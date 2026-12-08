import AppIntents
import UIKit

// Siri, Shortcuts and Apple Intelligence actions for Forward.
//
// Every action only OPENS Forward with a forward:// link. Nothing is read from
// or written to the vault here: the app handles the link after the lock screen,
// and "Save" asks the person to confirm inside the app. Nothing from the vault is
// given to the system (no Spotlight index, no folder or item names).
// Added to the app target by plugins/withAppIntents.js.

@available(iOS 16.0, *)
@MainActor
private func openForward(_ action: String, _ items: [URLQueryItem]) {
  var components = URLComponents()
  components.scheme = "forward"
  components.host = action
  components.queryItems = items.isEmpty ? nil : items
  // URLComponents leaves "+" alone, but Forward reads "+" as a space.
  components.percentEncodedQuery = components.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
  guard let url = components.url else { return }
  UIApplication.shared.open(url, options: [:], completionHandler: nil)
}

@available(iOS 16.0, *)
struct SearchForwardIntent: AppIntent {
  static let title: LocalizedStringResource = "Search Forward"
  static let description = IntentDescription("Opens Forward's search. Forward asks for your passcode or Face ID first.")
  static let openAppWhenRun: Bool = true

  @Parameter(title: "Search for")
  var query: String?

  @MainActor
  func perform() async throws -> some IntentResult {
    openForward("search", [URLQueryItem(name: "q", value: query ?? "")])
    return .result()
  }
}

@available(iOS 16.0, *)
struct SaveToForwardIntent: AppIntent {
  static let title: LocalizedStringResource = "Save to Forward"
  static let description = IntentDescription("Saves text or a link to Forward, where it is sorted on your phone. You confirm inside Forward.")
  static let openAppWhenRun: Bool = true

  @Parameter(title: "Text or link")
  var text: String

  @MainActor
  func perform() async throws -> some IntentResult {
    openForward("save", [URLQueryItem(name: "text", value: text)])
    return .result()
  }
}

@available(iOS 16.0, *)
struct OpenForwardFolderIntent: AppIntent {
  static let title: LocalizedStringResource = "Open folder in Forward"
  static let description = IntentDescription("Opens a Forward folder by its name, for example Bangalore.")
  static let openAppWhenRun: Bool = true

  @Parameter(title: "Folder name")
  var name: String

  @MainActor
  func perform() async throws -> some IntentResult {
    openForward("folder", [URLQueryItem(name: "name", value: name)])
    return .result()
  }
}

@available(iOS 16.0, *)
struct ForwardAppShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(
      intent: SearchForwardIntent(),
      phrases: ["Search \(.applicationName)", "Find something in \(.applicationName)"],
      shortTitle: "Search Forward",
      systemImageName: "magnifyingglass"
    )
    AppShortcut(
      intent: SaveToForwardIntent(),
      phrases: ["Save to \(.applicationName)", "Add to \(.applicationName)"],
      shortTitle: "Save to Forward",
      systemImageName: "tray.and.arrow.down"
    )
    AppShortcut(
      intent: OpenForwardFolderIntent(),
      phrases: ["Open a folder in \(.applicationName)"],
      shortTitle: "Open folder",
      systemImageName: "folder"
    )
  }
}
