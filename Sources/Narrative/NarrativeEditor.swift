import AppKit
import SwiftUI

struct NarrativeEditor: NSViewRepresentable {
  @Binding var document: NoteDocument
  var focusRequest: Int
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
    editor.setAccessibilityHelp("Tabでリスト。⌘1〜3で見出し。文字を選択して装飾。")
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
    coordinator.parent = self
    guard let editor = scroll.documentView as? SourceTextView else { return }
    if shouldFocus {
      DispatchQueue.main.async { [weak editor] in
        guard let editor else { return }
        editor.window?.makeFirstResponder(editor)
      }
    }
    guard !editor.hasMarkedText(), editor.lastDocument != document else { return }
    coordinator.dismissFormatting()
    editor.load(document)
  }

  @MainActor
  final class Coordinator: NSObject, NSTextViewDelegate {
    var parent: NarrativeEditor
    private var formattingRange: NSRange?
    private var formattingTask: Task<Void, Never>?
    private var popover: NSPopover?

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
      updateFormatting(editor)
    }

    func textViewDidChangeSelection(_ notification: Notification) {
      guard let editor = notification.object as? SourceTextView,
        !editor.externalUpdate, !editor.hasMarkedText()
      else { return }
      editor.syncTypingStyle()
      updateFormatting(editor)
    }

    func textView(_ textView: NSTextView, clickedOnLink link: Any, at charIndex: Int) -> Bool {
      guard let url = link as? URL else { return false }
      parent.open(url)
      return true
    }

    func dismissFormatting() {
      formattingTask?.cancel()
      formattingRange = nil
      popover?.close()
      popover = nil
    }

    func editorDidBlur(_ editor: SourceTextView) {
      if popover?.isShown != true { dismissFormatting() }
    }

    private func updateFormatting(_ editor: SourceTextView) {
      let selection = editor.selectedRange()
      guard editor.window?.firstResponder === editor, selection.length > 0,
        !((editor.string as NSString).substring(with: selection).contains(where: \.isNewline))
      else {
        dismissFormatting()
        return
      }
      guard formattingRange != selection else { return }
      dismissFormatting()
      formattingRange = selection
      formattingTask = Task { [weak self, weak editor] in
        try? await Task.sleep(for: .milliseconds(140))
        guard !Task.isCancelled, let self, let editor, editor.selectedRange() == selection else {
          return
        }
        self.showFormatting(editor, selection: selection)
      }
    }

    private func showFormatting(_ editor: SourceTextView, selection: NSRange) {
      guard let window = editor.window, window.firstResponder === editor else { return }
      let panel = NSPopover()
      panel.behavior = .semitransient
      panel.animates = false
      panel.contentViewController = NSHostingController(
        rootView: SelectionFormatting(
          format: { [weak self, weak editor] format in
            guard let editor, let self else { return }
            editor.window?.makeFirstResponder(editor)
            editor.applyFormat(format, to: selection)
            self.dismissFormatting()
          },
          link: { [weak self, weak editor] url in
            guard let editor, let self else { return }
            editor.window?.makeFirstResponder(editor)
            editor.applyLink(url, to: selection)
            self.dismissFormatting()
          }
        ))
      let bounds = editor.firstRect(forCharacterRange: selection, actualRange: nil)
      let anchor = editor.convert(window.convertFromScreen(bounds), from: nil)
      popover = panel
      panel.show(relativeTo: anchor, of: editor, preferredEdge: .minY)
    }
  }
}

private struct SelectionFormatting: View {
  let format: (NoteDocument.Decoration) -> Void
  let link: (URL) -> Void
  @State private var editingLink = false
  @State private var address = ""
  @FocusState private var addressFocused: Bool

  private var url: URL? {
    guard let url = URL(string: address.trimmingCharacters(in: .whitespacesAndNewlines)),
      ["http", "https"].contains(url.scheme?.lowercased()), url.host != nil
    else { return nil }
    return url
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      HStack(spacing: 4) {
        action("太字", icon: "bold") { format(.bold) }
        action("斜体", icon: "italic") { format(.italic) }
        action("取り消し線", icon: "strikethrough") { format(.strike) }
        action("インラインコード", icon: "chevron.left.forwardslash.chevron.right") { format(.code) }
        action("リンク", icon: "link") { editingLink.toggle() }
      }
      if editingLink {
        HStack {
          TextField("https://", text: $address)
            .focused($addressFocused)
            .onSubmit(submit)
          Button("適用", action: submit).disabled(url == nil)
        }
        .onAppear { addressFocused = true }
      }
    }
    .padding(8)
    .frame(minWidth: 180)
  }

  private func submit() {
    if let url { link(url) }
  }

  private func action(_ title: String, icon: String, perform: @escaping () -> Void) -> some View {
    Button(action: perform) {
      Label(title, systemImage: icon).labelStyle(.iconOnly).frame(width: 27, height: 26)
    }
    .buttonStyle(.borderless)
    .help(title)
  }
}
