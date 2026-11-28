import AppKit
import SwiftUI

struct EditorCommand: Equatable {
  enum Action: Equatable {
    case codeBlock, quote, link
    case decoration(NoteDocument.Decoration)
  }

  let id: Int
  let action: Action
}

struct NarrativeEditor: NSViewRepresentable {
  @Binding var title: String
  @Binding var document: NoteDocument
  var command: EditorCommand?
  var metrics = EditorMetrics()
  var theme = EditorTheme()
  var open: (URL) -> Void

  func makeCoordinator() -> Coordinator { Coordinator(self) }

  func makeNSView(context: Context) -> NSScrollView {
    let storage = NSTextStorage()
    let layout = BlockLayoutManager()
    let container = NSTextContainer(size: NSSize(width: 0, height: CGFloat.greatestFiniteMagnitude))
    container.widthTracksTextView = false
    container.lineFragmentPadding = 0
    storage.addLayoutManager(layout)
    layout.addTextContainer(container)

    let editor = SourceTextView(frame: .zero, textContainer: container)
    storage.delegate = editor.blockSpacing
    layout.delegate = editor.blockSpacing
    let scroll = NSScrollView()
    scroll.drawsBackground = false
    scroll.hasVerticalScroller = true
    editor.minSize = .zero
    editor.maxSize = NSSize(
      width: CGFloat.greatestFiniteMagnitude, height: CGFloat.greatestFiniteMagnitude)
    editor.isVerticallyResizable = true
    editor.autoresizingMask = [.width]
    editor.drawsBackground = false
    // No top inset: the title's paragraph spacing holds the space above it.
    editor.textContainerInset = NSSize(width: SourceTextView.blockInset, height: 0)
    editor.isRichText = true
    editor.allowsUndo = true
    editor.isAutomaticQuoteSubstitutionEnabled = false
    editor.isAutomaticDashSubstitutionEnabled = false
    editor.isAutomaticTextReplacementEnabled = false
    editor.isAutomaticLinkDetectionEnabled = false
    editor.isContinuousSpellCheckingEnabled = false
    editor.setAccessibilityLabel("メモ")
    editor.setAccessibilityHelp("Tabでリスト。ルートでEnterを押すと見出し。文字装飾はツールバーから行えます。")
    scroll.documentView = editor
    // Fill the visible height, so a click below the text still lands in it.
    scroll.contentView.postsFrameChangedNotifications = true
    context.coordinator.fillHeight = NotificationCenter.default.addObserver(
      forName: NSView.frameDidChangeNotification, object: scroll.contentView, queue: .main
    ) { [weak editor, weak clip = scroll.contentView] _ in
      MainActor.assumeIsolated {
        guard let editor, let clip else { return }
        editor.minSize = NSSize(width: 0, height: clip.bounds.height)
        editor.sizeToFit()
      }
    }

    let coordinator = context.coordinator
    editor.coordinator = coordinator
    editor.delegate = coordinator
    editor.theme = theme
    editor.metrics = metrics
    applyTheme(to: scroll)
    editor.load(title: title, body: document)
    if title.isEmpty {
      // A new note starts on its title.
      DispatchQueue.main.async { [weak editor] in
        guard let editor else { return }
        editor.window?.makeFirstResponder(editor)
        editor.setSelectedRange(NSRange(location: 0, length: 0))
      }
    }
    return scroll
  }

  func updateNSView(_ scroll: NSScrollView, context: Context) {
    let coordinator = context.coordinator
    let pending = coordinator.parent.command?.id != command?.id ? command : nil
    coordinator.parent = self
    guard let editor = scroll.documentView as? SourceTextView else { return }
    applyTheme(to: scroll)
    if editor.theme != theme { editor.theme = theme }
    if editor.metrics != metrics { editor.metrics = metrics }
    if !editor.hasMarkedText(), editor.lastTitle != title || editor.lastBody != document {
      editor.load(title: title, body: document)
      // Loading applies the root heading rule; store the note in that shape.
      if editor.lastBody != document {
        let body = editor.lastBody
        DispatchQueue.main.async { [binding = $document] in binding.wrappedValue = body }
      }
    }
    if let pending {
      DispatchQueue.main.async { [weak editor] in
        guard let editor, let window = editor.window else { return }
        window.makeFirstResponder(editor)
        editor.perform(pending.action)
      }
    }
  }

  private func applyTheme(to scroll: NSScrollView) {
    scroll.drawsBackground = true
    scroll.backgroundColor = theme.background
    scroll.appearance = theme.colorScheme.map {
      NSAppearance(named: $0 == .dark ? .darkAqua : .aqua)!
    }
  }

  @MainActor
  final class Coordinator: NSObject, NSTextViewDelegate {
    var parent: NarrativeEditor
    nonisolated(unsafe) var fillHeight: NSObjectProtocol?

    init(_ parent: NarrativeEditor) { self.parent = parent }

    deinit {
      if let fillHeight { NotificationCenter.default.removeObserver(fillHeight) }
    }

    func textDidChange(_ notification: Notification) {
      guard let editor = notification.object as? SourceTextView else { return }
      sourceChanged(editor)
    }

    func sourceChanged(_ editor: SourceTextView) {
      guard !editor.hasMarkedText(), !editor.externalUpdate else { return }
      _ = editor.normalizeRootsIfNeeded()
      let (title, body) = editor.readNote()
      editor.lastTitle = title
      editor.lastBody = body
      if parent.title != title { parent.title = title }
      if parent.document != body { parent.document = body }
      editor.scheduleControlsUpdate()
      editor.needsDisplay = true
    }

    func textViewDidChangeSelection(_ notification: Notification) {
      guard let editor = notification.object as? SourceTextView,
        !editor.externalUpdate, !editor.hasMarkedText()
      else { return }
      editor.syncTypingStyle()
    }

    func textView(_ textView: NSTextView, clickedOnLink link: Any, at charIndex: Int) -> Bool {
      guard let url = link as? URL else { return false }
      parent.open(url)
      return true
    }

  }
}
