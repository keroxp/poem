import AppKit
import Testing

@testable import Narrative

@MainActor
struct EditorLinkTests {
  private func editor(_ text: String = "") -> SourceTextView {
    _ = NSApplication.shared
    let storage = NSTextStorage()
    let layout = BlockLayoutManager()
    let container = NSTextContainer(size: NSSize(width: 700, height: 10000))
    storage.addLayoutManager(layout)
    layout.addTextContainer(container)
    let editor = SourceTextView(
      frame: NSRect(x: 0, y: 0, width: 800, height: 600), textContainer: container)
    storage.delegate = editor.blockSpacing
    layout.delegate = editor.blockSpacing
    editor.isRichText = true
    editor.allowsUndo = true
    var body = NoteDocument()
    body.paragraphs = [.init(runs: [.init(text: text)])]
    editor.load(title: "Title", body: body)
    editor.setSelectedRange(NSRange(location: 6 + text.utf16.count, length: 0))
    editor.syncTypingStyle()
    return editor
  }

  private func address(_ editor: SourceTextView, at offset: Int) -> String? {
    (editor.textStorage?.attribute(.link, at: offset, effectiveRange: nil) as? URL)?.absoluteString
  }

  @Test func typedURLTracksEditsAndStopsAtWhitespace() {
    let editor = editor()
    editor.insertText("https://example.com", replacementRange: editor.selectedRange())
    #expect(address(editor, at: 6) == "https://example.com")
    editor.insertText("/path", replacementRange: editor.selectedRange())
    #expect(address(editor, at: 6) == "https://example.com/path")
    editor.insertText(" next", replacementRange: editor.selectedRange())
    #expect(address(editor, at: 6) == "https://example.com/path")
    #expect(address(editor, at: editor.string.utf16.count - 1) == nil)
    #expect(editor.readNote().body.paragraphs[0].runs.first?.linkMode == .automatic)
    #expect(editor.readNote().body.markdown.contains("https://example.com/path"))
    editor.insertText("broken", replacementRange: NSRange(location: 6, length: 24))
    #expect(address(editor, at: 6) == nil)
  }

  @Test func pastedURLsExcludePunctuationAndKeepSelections() {
    let editor = editor("See https://example.com/test, then https://example.org.")
    let selection = editor.selectedRanges
    editor.refreshAutomaticLinks()
    #expect(address(editor, at: 10) == "https://example.com/test")
    #expect(address(editor, at: editor.string.utf16.count - 2) == "https://example.org")
    #expect(address(editor, at: editor.string.utf16.count - 1) == nil)
    #expect(editor.selectedRanges == selection)
  }

  @Test func titleAndCodeAreExcluded() {
    let editor = editor()
    var body = NoteDocument()
    body.paragraphs = [
      .init(
        style: .init(code: true, codeBlockID: UUID()), runs: [.init(text: "https://example.com")]),
      .init(runs: [.init(text: "https://example.org", decorations: [.code])]),
    ]
    editor.load(title: "https://example.net", body: body)
    editor.refreshAutomaticLinks()
    #expect(editor.readNote().body.paragraphs.allSatisfy { $0.runs.allSatisfy { $0.link == nil } })
    #expect(address(editor, at: 0) == nil)
  }

  @Test func existingLinkEditingExpandsAcrossDecoratedRuns() throws {
    let editor = editor()
    var body = NoteDocument()
    body.paragraphs = [
      .init(runs: [
        .init(text: "Hello", decorations: [.bold], link: "https://example.com"),
        .init(text: " world", link: "https://example.com"),
      ])
    ]
    editor.load(title: "Title", body: body)
    editor.setSelectedRange(NSRange(location: 8, length: 0))
    let context = try #require(editor.linkEditingContext())
    #expect(context.range == NSRange(location: 6, length: 11))
    #expect(context.label == "Hello world")
    #expect(context.address == "https://example.com")
    editor.updateLink(in: context, label: context.label, url: URL(string: "https://example.org")!)
    #expect(editor.readNote().body.paragraphs[0].runs[0].decorations == [.bold])
    #expect(
      editor.readNote().body.paragraphs[0].runs.allSatisfy { $0.link == "https://example.org" })
    #expect(editor.readNote().title == "Title")
  }

  @Test func canRenameInsertAndRemoveLinks() throws {
    let editor = editor("label")
    editor.setSelectedRange(NSRange(location: 6, length: 5))
    let context = try #require(editor.linkEditingContext())
    editor.updateLink(in: context, label: "New label", url: URL(string: "https://example.com")!)
    #expect(editor.readNote().body.plainText == "New label")
    editor.setSelectedRange(NSRange(location: 8, length: 0))
    let linked = try #require(editor.linkEditingContext())
    editor.updateLink(in: linked, label: linked.label, url: nil)
    #expect(editor.readNote().body.paragraphs[0].runs.allSatisfy { $0.link == nil })
    editor.setSelectedRange(NSRange(location: editor.string.utf16.count, length: 0))
    let empty = try #require(editor.linkEditingContext())
    editor.updateLink(in: empty, label: "Added", url: URL(string: "https://example.org")!)
    #expect(editor.readNote().body.plainText == "New labelAdded")
    #expect(address(editor, at: editor.string.utf16.count - 1) == "https://example.org")
  }

  @Test func removedAutoLinkStaysRemovedAcrossSaveAndReload() throws {
    let editor = editor("https://example.com")
    editor.refreshAutomaticLinks()
    editor.setSelectedRange(NSRange(location: 10, length: 0))
    let context = try #require(editor.linkEditingContext())
    editor.updateLink(in: context, label: context.label, url: nil)
    let body = editor.readNote().body
    let decoded = try JSONDecoder().decode(NoteDocument.self, from: JSONEncoder().encode(body))
    editor.load(title: "Title", body: decoded)
    editor.refreshAutomaticLinks()
    #expect(address(editor, at: 6) == nil)
    #expect(editor.readNote().body.paragraphs[0].runs.first?.linkMode == .suppressed)
  }

  @Test func explicitDestinationSurvivesAutomaticDetection() {
    let editor = editor("https://example.com")
    editor.applyLink(
      URL(string: "https://destination.example")!, to: NSRange(location: 6, length: 19))
    editor.refreshAutomaticLinks()
    #expect(address(editor, at: 6) == "https://destination.example")
  }

  @Test func automaticLinksWaitForComposition() {
    let editor = editor()
    editor.setMarkedText(
      "https://example.com", selectedRange: NSRange(location: 19, length: 0),
      replacementRange: editor.selectedRange())
    editor.refreshAutomaticLinks()
    #expect(editor.hasMarkedText())
    #expect(address(editor, at: 6) == nil)
    editor.unmarkText()
    #expect(address(editor, at: 6) == "https://example.com")
  }

  @Test func oldDocumentsWithoutLinkModeStillDecode() throws {
    let data = Data(
      #"{"roots":[{"runs":[{"text":"Link","decorations":[],"link":"https://example.com"}],"heading":false,"code":false,"children":[]}]}"#
        .utf8)
    let document = try JSONDecoder().decode(NoteDocument.self, from: data)
    #expect(document.paragraphs[0].runs[0].link == "https://example.com")
    #expect(document.paragraphs[0].runs[0].linkMode == nil)
  }

  @Test func automaticLinkAndRemovalSupportUndoRedo() throws {
    let editor = editor()
    let window = NSWindow(
      contentRect: NSRect(x: 0, y: 0, width: 800, height: 600), styleMask: [.titled],
      backing: .buffered, defer: false)
    window.contentView = editor
    window.makeFirstResponder(editor)
    editor.setSelectedRange(NSRange(location: 6, length: 0))
    editor.syncTypingStyle()
    editor.insertText("https://example.com", replacementRange: editor.selectedRange())
    editor.breakUndoCoalescing()
    editor.undoManager?.undo()
    #expect(editor.string == "Title\n")
    editor.undoManager?.redo()
    #expect(address(editor, at: 6) == "https://example.com")
    editor.setSelectedRange(NSRange(location: 10, length: 0))
    let context = try #require(editor.linkEditingContext())
    editor.updateLink(in: context, label: context.label, url: nil)
    #expect(address(editor, at: 6) == nil)
    editor.undoManager?.undo()
    #expect(address(editor, at: 6) == "https://example.com")
    editor.undoManager?.redo()
    #expect(address(editor, at: 6) == nil)
  }

  @Test func invalidAddressesAreRejected() {
    for value in [
      "", "example.com", "https://", "https://exa mple.com", "javascript:alert(1)",
      "file:///tmp/file",
    ] {
      #expect(LinkAddress.parse(value) == nil)
    }
    #expect(LinkAddress.parse("  HTTPS://example.com/path  ")?.scheme == "https")
    #expect(LinkAddress.parse("narrative://page?title=Test") != nil)
  }
}
