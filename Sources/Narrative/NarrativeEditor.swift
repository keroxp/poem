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

/// The title's field editor: a multi-line paste keeps the first line and hands the rest on.
final class TitleFieldEditor: NSTextView {
  var onMultilinePaste: ((String) -> Void)?

  override func paste(_ sender: Any?) {
    if let text = NSPasteboard.general.string(forType: .string),
      text.contains(where: \.isNewline), let onMultilinePaste
    {
      onMultilinePaste(text)
    } else {
      super.paste(sender)
    }
  }
}

final class TitleFieldCell: NSTextFieldCell {
  let editor: TitleFieldEditor = {
    let editor = TitleFieldEditor()
    editor.isFieldEditor = true
    return editor
  }()

  override func fieldEditor(for controlView: NSView) -> NSTextView? { editor }
}

// Scrolls the title together with the body: a flipped document view stacking both.
final class EditorDocumentView: NSView {
  static let titleTop: CGFloat = 34
  static let spacing: CGFloat = 14

  let titleField = NSTextField(string: "")
  let textView: SourceTextView
  private var laying = false

  override var isFlipped: Bool { true }

  init(textView: SourceTextView) {
    self.textView = textView
    super.init(frame: .zero)
    let cell = TitleFieldCell(textCell: "")
    cell.isEditable = true
    cell.isSelectable = true
    titleField.cell = cell
    cell.editor.onMultilinePaste = { [weak self] in self?.pasteIntoTitle($0) }
    titleField.isBordered = false
    titleField.drawsBackground = false
    titleField.focusRingType = .none
    titleField.font = .systemFont(ofSize: 30, weight: .semibold)
    titleField.placeholderString = "タイトル"
    titleField.usesSingleLineMode = true
    titleField.lineBreakMode = .byTruncatingTail
    titleField.cell?.isScrollable = true
    titleField.setAccessibilityLabel("メモのタイトル")
    addSubview(titleField)
    addSubview(textView)
    textView.postsFrameChangedNotifications = true
    NotificationCenter.default.addObserver(
      self, selector: #selector(relayout), name: NSView.frameDidChangeNotification,
      object: textView)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError() }

  /// The first line becomes the title; the remaining lines go to the top of the body.
  private func pasteIntoTitle(_ text: String) {
    var lines = text.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n")
    while lines.first?.trimmingCharacters(in: .whitespaces).isEmpty == true { lines.removeFirst() }
    guard !lines.isEmpty else { return }
    var title = lines.removeFirst().trimmingCharacters(in: .whitespaces)
    // A Markdown heading or Scrapbox title line loses its markup.
    if title.hasPrefix("#") {
      title = String(title.drop { $0 == "#" }).trimmingCharacters(in: .whitespaces)
    }
    if let editor = titleField.currentEditor() as? NSTextView {
      editor.insertText(title, replacementRange: editor.selectedRange())
    }
    while lines.first?.trimmingCharacters(in: .whitespaces).isEmpty == true { lines.removeFirst() }
    let body = lines.joined(separator: "\n")
    guard !body.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
    window?.makeFirstResponder(textView)
    textView.insertAtStart(body)
  }

  override func viewDidMoveToSuperview() {
    super.viewDidMoveToSuperview()
    guard let clip = superview else { return }
    clip.postsFrameChangedNotifications = true
    NotificationCenter.default.addObserver(
      self, selector: #selector(relayout), name: NSView.frameDidChangeNotification, object: clip)
    relayout()
  }

  @objc func relayout() {
    guard !laying, let clip = superview else { return }
    laying = true
    defer { laying = false }
    let width = clip.bounds.width
    let titleHeight = ceil(titleField.intrinsicContentSize.height)
    let textTop = Self.titleTop + titleHeight + Self.spacing
    textView.minSize = NSSize(width: 0, height: max(0, clip.bounds.height - textTop))
    if textView.frame.minY != textTop || textView.frame.width != width {
      textView.frame = NSRect(
        x: 0, y: textTop, width: width, height: max(textView.frame.height, textView.minSize.height))
    }
    textView.sizeToFit()
    let inset = textView.textContainerInset.width
    titleField.frame = NSRect(
      x: inset, y: Self.titleTop, width: max(0, width - inset * 2), height: titleHeight)
    let size = NSSize(width: width, height: max(clip.bounds.height, textView.frame.maxY))
    if frame.size != size { setFrameSize(size) }
  }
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
    let scroll = NSScrollView()
    scroll.drawsBackground = false
    scroll.hasVerticalScroller = true
    editor.minSize = .zero
    editor.maxSize = NSSize(
      width: CGFloat.greatestFiniteMagnitude, height: CGFloat.greatestFiniteMagnitude)
    editor.isVerticallyResizable = true
    editor.drawsBackground = false
    editor.textContainerInset = NSSize(width: SourceTextView.blockInset, height: 8)
    editor.isRichText = true
    editor.allowsUndo = true
    editor.isAutomaticQuoteSubstitutionEnabled = false
    editor.isAutomaticDashSubstitutionEnabled = false
    editor.isAutomaticTextReplacementEnabled = false
    editor.isAutomaticLinkDetectionEnabled = false
    editor.isContinuousSpellCheckingEnabled = false
    editor.setAccessibilityLabel("本文")
    editor.setAccessibilityHelp("Tabでリスト。ルートでEnterを押すと見出し。文字装飾はツールバーから行えます。")
    let content = EditorDocumentView(textView: editor)
    scroll.documentView = content

    let coordinator = context.coordinator
    editor.coordinator = coordinator
    editor.delegate = coordinator
    editor.theme = theme
    editor.metrics = metrics
    editor.load(document)
    applyTheme(to: scroll, content: content)
    content.titleField.stringValue = title
    content.titleField.delegate = coordinator
    if title.isEmpty {
      DispatchQueue.main.async { [weak content] in
        guard let content else { return }
        content.window?.makeFirstResponder(content.titleField)
      }
    }
    return scroll
  }

  func updateNSView(_ scroll: NSScrollView, context: Context) {
    let coordinator = context.coordinator
    let pending = coordinator.parent.command?.id != command?.id ? command : nil
    coordinator.parent = self
    guard let content = scroll.documentView as? EditorDocumentView else { return }
    let editor = content.textView
    if editor.theme != theme {
      editor.theme = theme
      content.relayout()
    }
    applyTheme(to: scroll, content: content)
    if editor.metrics != metrics {
      editor.metrics = metrics
      content.relayout()
    }
    if content.titleField.currentEditor() == nil, content.titleField.stringValue != title {
      content.titleField.stringValue = title
    }
    if !editor.hasMarkedText(), editor.lastDocument != document { editor.load(document) }
    if let pending {
      DispatchQueue.main.async { [weak editor] in
        guard let editor, let window = editor.window else { return }
        window.makeFirstResponder(editor)
        editor.perform(pending.action)
      }
    }
  }

  private func applyTheme(to scroll: NSScrollView, content: EditorDocumentView) {
    scroll.drawsBackground = true
    scroll.backgroundColor = theme.background
    scroll.appearance = theme.colorScheme.map {
      NSAppearance(named: $0 == .dark ? .darkAqua : .aqua)!
    }
    content.titleField.textColor = theme.headingText
    content.titleField.font = theme.font(size: 30, heading: true)
    if let fieldEditor = content.titleField.currentEditor() as? NSTextView,
      !fieldEditor.hasMarkedText()
    {
      fieldEditor.textColor = theme.headingText
      fieldEditor.insertionPointColor = theme.headingText
      fieldEditor.font = theme.font(size: 30, heading: true)
      fieldEditor.selectedTextAttributes = [.backgroundColor: theme.selection]
    }
    content.relayout()
  }

  @MainActor
  final class Coordinator: NSObject, NSTextViewDelegate, NSTextFieldDelegate {
    var parent: NarrativeEditor

    init(_ parent: NarrativeEditor) { self.parent = parent }

    func controlTextDidChange(_ notification: Notification) {
      guard let field = notification.object as? NSTextField else { return }
      if parent.title != field.stringValue { parent.title = field.stringValue }
    }

    func control(_ control: NSControl, textView: NSTextView, doCommandBy selector: Selector) -> Bool
    {
      guard selector == #selector(NSResponder.insertNewline(_:)),
        let content = control.superview as? EditorDocumentView
      else { return false }
      content.window?.makeFirstResponder(content.textView)
      return true
    }

    func textDidChange(_ notification: Notification) {
      guard let editor = notification.object as? SourceTextView else { return }
      sourceChanged(editor)
    }

    func sourceChanged(_ editor: SourceTextView) {
      guard !editor.hasMarkedText(), !editor.externalUpdate else { return }
      let updated = editor.readDocument()
      editor.lastDocument = updated
      if parent.document != updated { parent.document = updated }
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
