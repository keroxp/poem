import AppKit

enum AppBuild {
  static let name =
    Bundle.main.object(forInfoDictionaryKey: "CFBundleDisplayName") as? String
    ?? "Narrative"
  static let branch = Bundle.main.object(forInfoDictionaryKey: "NarrativeBranch") as? String
  private static let worktreeID =
    Bundle.main.object(forInfoDictionaryKey: "NarrativeWorktreeID") as? String

  static var notesDirectory: URL {
    let support = URL.applicationSupportDirectory
    if let worktreeID {
      return support.appending(path: "Narrative Worktrees", directoryHint: .isDirectory)
        .appending(path: worktreeID, directoryHint: .isDirectory)
    }
    return support.appending(path: "Narrative", directoryHint: .isDirectory)
  }

  static func windowTitle(_ title: String) -> String {
    guard worktreeID != nil, let branch else { return title }
    return "\(title) — \(branch)"
  }

  @MainActor static func showAbout() {
    var options: [NSApplication.AboutPanelOptionKey: Any] = [.applicationName: name]
    if let branch,
      let commit = Bundle.main.object(forInfoDictionaryKey: "NarrativeCommit") as? String
    {
      let dirty = Bundle.main.object(forInfoDictionaryKey: "NarrativeDirty") as? Bool == true
      let status = dirty ? "未コミットの変更あり" : "未コミットの変更なし"
      options[.credits] = NSAttributedString(string: "\(branch)\n\(commit)\n\(status)")
    }
    NSApp.orderFrontStandardAboutPanel(options: options)
  }
}
