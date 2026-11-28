import AppKit
import Testing

@testable import Narrative

@MainActor
struct EditorThemeTests {
  private func editor() -> SourceTextView {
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
    return editor
  }

  @Test func switchingThemesPreservesDocumentAndSelections() {
    let editor = editor()
    var document = NoteDocument()
    let codeID = UUID()
    document.paragraphs = [
      .init(style: .init(heading: true), runs: [.init(text: "見出し")]),
      .init(
        style: .init(depth: 1, number: 1),
        runs: [
          .init(text: "太字", decorations: [.bold, .italic, .strike]),
          .init(text: "リンク", link: "https://example.com"),
        ]),
      .init(style: .init(code: true, codeBlockID: codeID), runs: [.init(text: "let x = 1")]),
      .init(style: .init(quote: true), runs: [.init(text: "引用")]),
      .init(),
    ]
    editor.load(title: "Title", body: document)
    editor.selectedRanges = [
      NSValue(range: NSRange(location: 0, length: 1)),
      NSValue(range: NSRange(location: 4, length: 1)),
    ]
    let selections = editor.selectedRanges
    for preset in EditorThemePreset.allCases {
      editor.theme = EditorTheme(preset: preset, fontFamily: "Helvetica")
      #expect(editor.readNote().body == document)
      #expect(editor.selectedRanges == selections)
      #expect(editor.readNote().body.markdown == document.markdown)
    }
  }

  @Test func customFontKeepsCodeMonospacedAndMissingFontsFallBack() throws {
    let editor = editor()
    var document = NoteDocument()
    document.paragraphs = [
      .init(
        style: .init(depth: 1),
        runs: [.init(text: "Body"), .init(text: "code", decorations: [.code])])
    ]
    editor.load(title: "Title", body: document)
    editor.theme = EditorTheme(preset: .sepia, fontFamily: "Helvetica")
    let storage = try #require(editor.textStorage)
    let bodyFont = try #require(storage.attribute(.font, at: 6, effectiveRange: nil) as? NSFont)
    let codeFont = try #require(storage.attribute(.font, at: 10, effectiveRange: nil) as? NSFont)
    #expect(bodyFont.familyName == "Helvetica")
    #expect(codeFont.isFixedPitch)
    editor.theme = EditorTheme(fontFamily: "__UnavailableFont__")
    let fallback = try #require(storage.attribute(.font, at: 6, effectiveRange: nil) as? NSFont)
    #expect(fallback == NSFont.systemFont(ofSize: 15))
    #expect(editor.readNote().body == document)
  }

  @Test func blockStylesUseIndependentColorsAndFonts() throws {
    let editor = editor()
    var document = NoteDocument()
    let codeID = UUID()
    document.paragraphs = [
      .init(style: .init(depth: 1), runs: [.init(text: "Body")]),
      .init(style: .init(heading: true), runs: [.init(text: "Heading")]),
      .init(style: .init(quote: true), runs: [.init(text: "Quote")]),
      .init(
        style: .init(code: true, codeBlockID: codeID, codeHeader: true),
        runs: [.init(text: "swift")]),
      .init(style: .init(code: true, codeBlockID: codeID), runs: [.init(text: "Code")]),
    ]
    editor.load(title: "Title", body: document)
    editor.theme = EditorTheme(
      fontFamily: "Helvetica", headingTextHex: "AA2233", quoteTextHex: "336644",
      quoteBackgroundHex: "F0F5F0", quoteBarHex: "115522", codeTextHex: "2233AA",
      codeBackgroundHex: "EFEFFF", codeHeaderHex: "555599",
      headingFontFamily: "Times", quoteFontFamily: "Georgia", codeFontFamily: "Menlo")
    let storage = try #require(editor.textStorage)
    let expectedColors = [
      editor.theme.text, editor.theme.headingText, editor.theme.quoteText, editor.theme.codeHeader,
      editor.theme.codeText,
    ]
    let expectedFamilies = ["Helvetica", "Times", "Georgia", "Menlo", "Menlo"]
    var offset = 6
    for (index, paragraph) in document.paragraphs.enumerated() {
      let color = try #require(
        storage.attribute(.foregroundColor, at: offset, effectiveRange: nil) as? NSColor)
      let font = try #require(storage.attribute(.font, at: offset, effectiveRange: nil) as? NSFont)
      #expect(color == expectedColors[index])
      #expect(font.familyName == expectedFamilies[index])
      offset += paragraph.text.utf16.count + 1
    }
    #expect(editor.readNote().body == document)
    // Clearing overrides restores inheritance without altering document formatting.
    editor.theme = EditorTheme(fontFamily: "Helvetica")
    let headingColor = try #require(
      storage.attribute(.foregroundColor, at: 11, effectiveRange: nil) as? NSColor)
    let headingFont = try #require(storage.attribute(.font, at: 11, effectiveRange: nil) as? NSFont)
    #expect(headingColor == editor.theme.text)
    #expect(headingFont.familyName == "Helvetica")
    #expect(editor.readNote().body == document)
  }

  @Test func themeUpdatesTitleWithoutApplyingBodyFormatting() throws {
    let editor = editor()
    var body = NoteDocument()
    body.paragraphs = [.init(style: .init(depth: 1), runs: [.init(text: "Body")])]
    editor.load(title: "Title", body: body)
    editor.theme = EditorTheme(headingTextHex: "AA2233", headingFontFamily: "Times")
    let storage = try #require(editor.textStorage)
    let font = try #require(storage.attribute(.font, at: 0, effectiveRange: nil) as? NSFont)
    let color = try #require(
      storage.attribute(.foregroundColor, at: 0, effectiveRange: nil) as? NSColor)
    #expect(font.pointSize == 30)
    #expect(font.familyName == "Times")
    #expect(color == editor.theme.headingText)
    #expect(storage.attribute(.titleLine, at: 0, effectiveRange: nil) as? Bool == true)
    #expect(storage.attribute(.heading, at: 0, effectiveRange: nil) == nil)
    #expect(editor.readNote().title == "Title")
    #expect(editor.readNote().body == body)
  }

  @Test func themeWaitsForJapaneseComposition() throws {
    let editor = editor()
    editor.load(title: "Title", body: NoteDocument())
    editor.setSelectedRange(NSRange(location: 6, length: 0))
    editor.setMarkedText(
      "にほん", selectedRange: NSRange(location: 3, length: 0),
      replacementRange: NSRange(location: NSNotFound, length: 0))
    #expect(editor.hasMarkedText())
    editor.theme = EditorTheme(preset: .midnight)
    #expect(editor.hasMarkedText())
    #expect(editor.string == "Title\nにほん")
    editor.unmarkText()
    #expect(!editor.hasMarkedText())
    #expect(editor.string == "Title\nにほん")
    let color = try #require(
      editor.textStorage?.attribute(.foregroundColor, at: 6, effectiveRange: nil) as? NSColor)
    #expect(color == EditorThemePreset.midnight.text)
  }

  @Test func themeDoesNotReplaceTypingUndo() {
    let editor = editor()
    let window = NSWindow(
      contentRect: NSRect(x: 0, y: 0, width: 800, height: 600), styleMask: [.titled],
      backing: .buffered, defer: false)
    window.contentView = editor
    window.makeFirstResponder(editor)
    editor.load(title: "Title", body: NoteDocument())
    editor.setSelectedRange(NSRange(location: 6, length: 0))
    editor.insertText("hello", replacementRange: NSRange(location: NSNotFound, length: 0))
    editor.breakUndoCoalescing()
    #expect(editor.undoManager?.canUndo == true)
    editor.theme = EditorTheme(preset: .midnight)
    editor.undoManager?.undo()
    #expect(editor.string == "Title\n")
  }
}
