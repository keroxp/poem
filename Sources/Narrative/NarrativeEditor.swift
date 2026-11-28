import AppKit
import SwiftUI

struct NarrativeEditor: NSViewRepresentable {
  @Binding var document: NoteDocument
  var focusRequest: Int
  var codeBlockRequest: Int
  var open: (URL) -> Void

  func makeCoordinator() -> Coordinator { Coordinator(self) }

  func makeNSView(context: Context) -> NSScrollView {
    let storage = NSTextStorage()
    let layout = NSLayoutManager()
    let container = NSTextContainer(size: NSSize(width: 0, height: CGFloat.greatestFiniteMagnitude))
    container.widthTracksTextView = true
    container.lineFragmentPadding = 0
    storage.addLayoutManager(layout)
    layout.addTextContainer(container)

    let editor = SourceTextView(frame: .zero, textContainer: container)
    let scroll = NSScrollView()
    scroll.drawsBackground = false
    scroll.hasVerticalScroller = true
    editor.minSize = .zero
    editor.maxSize = NSSize(
      width: CGFloat.greatestFiniteMagnitude, height: CGFloat.greatestFiniteMagnitude)
    editor.isVerticallyResizable = true
    editor.autoresizingMask = [.width]
    editor.drawsBackground = false
    editor.textContainerInset = NSSize(width: 0, height: 8)
    editor.isRichText = true
    editor.allowsUndo = true
    editor.isAutomaticQuoteSubstitutionEnabled = false
    editor.isAutomaticDashSubstitutionEnabled = false
    editor.isAutomaticTextReplacementEnabled = false
    editor.isAutomaticLinkDetectionEnabled = false
    editor.isContinuousSpellCheckingEnabled = false
    editor.setAccessibilityLabel("本文")
    editor.setAccessibilityHelp("Tabでリスト。ルートでEnterを押すと見出し。文字を選択して右クリックすると装飾できます。")
    scroll.documentView = editor

    let coordinator = context.coordinator
    editor.coordinator = coordinator
    editor.delegate = coordinator
    editor.load(document)
    return scroll
  }

  func updateNSView(_ scroll: NSScrollView, context: Context) {
    let coordinator = context.coordinator
    let shouldFocus = coordinator.parent.focusRequest != focusRequest
    let insertCodeBlock = coordinator.parent.codeBlockRequest != codeBlockRequest
    coordinator.parent = self
    guard let editor = scroll.documentView as? SourceTextView else { return }
    if shouldFocus {
      DispatchQueue.main.async { [weak editor] in
        guard let editor else { return }
        editor.window?.makeFirstResponder(editor)
      }
    }
    if !editor.hasMarkedText(), editor.lastDocument != document { editor.load(document) }
    if insertCodeBlock {
      DispatchQueue.main.async { [weak editor] in
        guard let editor, let window = editor.window else { return }
        window.makeFirstResponder(editor)
        editor.toggleCodeBlock()
      }
    }
  }

  @MainActor
  final class Coordinator: NSObject, NSTextViewDelegate {
    var parent: NarrativeEditor

    init(_ parent: NarrativeEditor) { self.parent = parent }

    func textDidChange(_ notification: Notification) {
      guard let editor = notification.object as? SourceTextView else { return }
      sourceChanged(editor)
    }

    func sourceChanged(_ editor: SourceTextView) {
      guard !editor.hasMarkedText(), !editor.externalUpdate else { return }
      let updated = editor.readDocument()
      editor.lastDocument = updated
      if parent.document != updated { parent.document = updated }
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
