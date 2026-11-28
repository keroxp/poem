import AppKit
import SwiftUI

final class SourceTextView: NSTextView {
  static let blockInset = BlockMetrics.inset
  static let blockMargin = BlockMetrics.margin
  static let blockPadding = BlockMetrics.padding
  // The scroll view spans the whole pane; the text wraps within a centered column.
  static let columnMargin: CGFloat = 32

  /// Fixes paragraph spacing at block edges as the text changes (the storage's delegate).
  let blockSpacing = BlockSpacing()

  private var blockLayout: BlockLayoutManager? { layoutManager as? BlockLayoutManager }

  var metrics = EditorMetrics() {
    didSet {
      guard metrics != oldValue else { return }
      blockLayout?.metrics = metrics
      load(readDocument())
      updateInset()
    }
  }

  var theme = EditorTheme() {
    didSet {
      guard theme != oldValue else { return }
      themeRefreshPending = true
      applyPendingTheme()
    }
  }

  private var themeRefreshPending = false

  private func applyPendingTheme() {
    guard themeRefreshPending, !hasMarkedText() else { return }
    themeRefreshPending = false
    blockLayout?.theme = theme
    insertionPointColor = theme.text
    selectedTextAttributes = [.backgroundColor: theme.selection]
    linkTextAttributes = [.foregroundColor: theme.accent, .underlineStyle: 1]
    // Only display attributes change: keep text, undo history and all selections intact.
    refreshTheme()
  }

  private func refreshTheme() {
    guard let storage = textStorage else { return }
    let selections = selectedRanges
    let runs = storage.copy() as! NSAttributedString
    blockSpacing.titleAttributes = titleAttributes
    blockLayout?.titleFont = titleFont
    externalUpdate = true
    storage.beginEditing()
    runs.enumerateAttributes(in: NSRange(location: 0, length: runs.length)) { attrs, range, _ in
      if attrs[.titleLine] as? Bool == true {
        storage.addAttributes(self.titleAttributes, range: range)
        return
      }
      let style = self.style(attrs)
      let span = self.run(runs.attributedSubstring(from: range).string, attrs)
      storage.addAttributes(self.attributes(style, span), range: range)
    }
    storage.endEditing()
    selectedRanges = selections
    externalUpdate = false
    syncTypingStyle()
    needsDisplay = true
    scheduleControlsUpdate()
  }

  /// Space below the last line, about a page, so the end of a note can scroll up to a
  /// comfortable height. Held as the text container inset, with the origin pinned to the top
  /// so all of it lands below the text.
  var overscroll: CGFloat = 0 {
    didSet {
      guard overscroll != oldValue else { return }
      textContainerInset = NSSize(width: textContainerInset.width, height: overscroll / 2)
    }
  }

  /// A click in the room below the last line puts the caret at the end of the note,
  /// rather than starting a selection there.
  override func mouseDown(with event: NSEvent) {
    guard let layoutManager, let textContainer, event.clickCount == 1,
      event.modifierFlags.intersection([.shift, .command, .option, .control]).isEmpty
    else {
      super.mouseDown(with: event)
      return
    }
    let point = convert(event.locationInWindow, from: nil)
    layoutManager.ensureLayout(for: textContainer)
    let bottom = textContainerOrigin.y + layoutManager.usedRect(for: textContainer).maxY
    guard point.y > bottom else {
      super.mouseDown(with: event)
      return
    }
    window?.makeFirstResponder(self)
    setSelectedRange(NSRange(location: (string as NSString).length, length: 0))
    syncTypingStyle()
  }

  /// The first and last lines of a code or quote block include the block's margin and
  /// padding in their line box, which AppKit would draw the caret across. Draw it over the
  /// line's text only.
  override func drawInsertionPoint(in rect: NSRect, color: NSColor, turnedOn flag: Bool) {
    super.drawInsertionPoint(in: caretRect(fitting: rect), color: color, turnedOn: flag)
  }

  private func caretRect(fitting rect: NSRect) -> NSRect {
    guard let layoutManager, let textStorage else { return rect }
    let location = selectedRange().location
    let used: NSRect
    if location < textStorage.length {
      used = layoutManager.lineFragmentUsedRect(
        forGlyphAt: layoutManager.glyphIndexForCharacter(at: location), effectiveRange: nil)
    } else {
      used = layoutManager.extraLineFragmentUsedRect
    }
    guard used.height > 0 else { return rect }
    let top = max(rect.minY, textContainerOrigin.y + used.minY)
    let bottom = min(rect.maxY, textContainerOrigin.y + used.maxY)
    guard bottom > top else { return rect }
    return NSRect(x: rect.minX, y: top, width: rect.width, height: bottom - top)
  }

  override var textContainerOrigin: NSPoint {
    NSPoint(x: super.textContainerOrigin.x, y: 0)
  }

  override func setFrameSize(_ newSize: NSSize) {
    let widthChanged = newSize.width != frame.width
    super.setFrameSize(newSize)
    updateInset()
    // Move the copy buttons in the same frame as the text, not one run loop later.
    if widthChanged { updateBlockControls() } else { scheduleControlsUpdate() }
  }

  /// Sizes the text container to the wrap width and centers it with the inset.
  /// The wrap width stays put while the view resizes (sidebar animations), so only the
  /// inset moves and the text is not re-wrapped on every frame.
  private func updateInset() {
    guard let textContainer else { return }
    let width = frame.width
    let wrap = max(
      0,
      min(CGFloat(metrics.wrapWidth), width - Self.columnMargin * 2)
    ).rounded(.down)
    textContainer.widthTracksTextView = false
    if textContainer.size.width != wrap {
      textContainer.size = NSSize(width: wrap, height: CGFloat.greatestFiniteMagnitude)
    }
    let inset = ((width - wrap) / 2).rounded(.down)
    if textContainerInset.width != inset {
      textContainerInset = NSSize(width: inset, height: textContainerInset.height)
    }
  }
  weak var coordinator: NarrativeEditor.Coordinator?
  /// The title and body last loaded or read, to tell outside changes from our own.
  var lastTitle = ""
  var lastBody = NoteDocument()

  // MARK: Title line

  var titleFont: NSFont { theme.font(size: 30, heading: true) }
  /// Space above the title and between it and the body. Part of the title's line box rather
  /// than a text container inset, so nothing sits above the first line.
  static let titleSpacingBefore: CGFloat = 34
  static let titleSpacingAfter: CGFloat = 14

  var titleAttributes: [NSAttributedString.Key: Any] {
    let font = titleFont
    let para = NSMutableParagraphStyle()
    let lineHeight = ceil(font.ascender - font.descender + font.leading)
    para.minimumLineHeight = lineHeight
    para.maximumLineHeight = lineHeight
    para.paragraphSpacing = Self.titleSpacingAfter
    return [
      .font: font, .paragraphStyle: para, .foregroundColor: theme.headingText, .titleLine: true,
    ]
  }

  /// Splits the text into the note's title (first line) and body (the rest).
  func readNote() -> (title: String, body: NoteDocument) {
    let rows = readDocument().lines
    var body = NoteDocument()
    if rows.count > 1 { body.lines = Array(rows.dropFirst()) }
    return (rows.first?.text ?? "", body)
  }

  func load(title: String, body: NoteDocument) {
    var document = body
    document.lines.insert(NoteDocument.Line(runs: [.init(text: title)]), at: 0)
    load(document)
  }

  /// Whether the selection starts on the title line.
  private var selectionInTitle: Bool {
    selectedRange().location <= NSMaxRange(lineRanges.first ?? NSRange(location: 0, length: 0))
  }

  /// Puts the caret at the start of the body, adding a body line if there is none.
  private func moveToBody() {
    let positions = lineRanges
    if positions.count > 1 {
      setSelectedRange(NSRange(location: positions[1].location, length: 0))
      syncTypingStyle()
      return
    }
    var document = readDocument()
    document.lines.append(NoteDocument.Line())
    restore(document, selection: NSRange(location: NSMaxRange(positions[0]) + 1, length: 0))
  }

  /// A multi-line paste into the title keeps its first line there; the rest opens the body.
  private func pasteIntoTitle(_ text: String) {
    var rows = text.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n")
    while rows.first?.trimmingCharacters(in: .whitespaces).isEmpty == true { rows.removeFirst() }
    guard !rows.isEmpty else { return }
    var title = rows.removeFirst().trimmingCharacters(in: .whitespaces)
    // A Markdown heading or Scrapbox title line loses its markup.
    if title.hasPrefix("#") {
      title = String(title.drop { $0 == "#" }).trimmingCharacters(in: .whitespaces)
    }
    insertText(title, replacementRange: selectedRange())
    while rows.first?.trimmingCharacters(in: .whitespaces).isEmpty == true { rows.removeFirst() }
    let body = rows.joined(separator: "\n")
    guard !body.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
    insertAtBodyStart(body)
  }
  private(set) var externalUpdate = false
  // NSTextStorage cannot attach paragraph attributes after its final newline.
  private var finalStyle = NoteDocument.Style()
  private var insertionCarets: [NSValue] = []

  private func attributes(_ style: NoteDocument.Style, _ run: NoteDocument.Run)
    -> [NSAttributedString.Key: Any]
  {
    let para = NSMutableParagraphStyle()
    para.firstLineHeadIndent = CGFloat(style.depth * 19)
    // Code and quote text starts inside its block, which sits within the text column.
    if style.isCode || style.isQuote { para.firstLineHeadIndent += Self.blockInset }
    // Code and quotes keep the right edge clear for their copy button.
    if style.isCode { para.tailIndent = -(Self.blockInset + BlockCopyButton.reservedWidth) }
    if style.isQuote { para.tailIndent = -BlockCopyButton.reservedWidth }
    para.headIndent = para.firstLineHeadIndent
    let size = CGFloat(style.isHeading ? metrics.headingFontSize : metrics.fontSize)
    var font =
      style.isCode || run.decorations.contains(.code)
      ? theme.codeFont(size: size)
      : style.isQuote
        ? theme.quoteFont(size: size) : theme.font(size: size, heading: style.isHeading)
    if run.decorations.contains(.bold) {
      font = NSFontManager.shared.convert(font, toHaveTrait: .boldFontMask)
    }
    if run.decorations.contains(.italic) {
      font = NSFontManager.shared.convert(font, toHaveTrait: .italicFontMask)
    }
    // A fixed line box like CSS line-height, with the glyphs centered in it.
    let glyphHeight = font.ascender - font.descender
    let lineHeight = max(
      CGFloat(style.isHeading ? metrics.headingLineHeight : metrics.lineHeight), ceil(glyphHeight))
    para.minimumLineHeight = lineHeight
    para.maximumLineHeight = lineHeight
    var result: [NSAttributedString.Key: Any] = [
      .font: font, .paragraphStyle: para, .baselineOffset: (lineHeight - glyphHeight) / 2,
      .foregroundColor: theme.foreground(for: style),
      .depth: style.depth, .codeBlock: style.isCode,
      .quote: style.isQuote,
      .decorations: run.decorations.map(\.rawValue).sorted(),
    ]
    if let n = style.number { result[.number] = n }
    if run.decorations.contains(.strike) { result[.strikethroughStyle] = 1 }
    if let mode = run.linkMode { result[.linkMode] = mode.rawValue }
    if let link = run.link { result[.link] = URL(string: link) ?? (link as Any) }
    return result
  }

  private func style(_ attrs: [NSAttributedString.Key: Any]) -> NoteDocument.Style {
    NoteDocument.Style(attributes: attrs)
  }

  private func run(_ text: String, _ attrs: [NSAttributedString.Key: Any]) -> NoteDocument.Run {
    let flags = (attrs[.decorations] as? [String] ?? []).compactMap(
      NoteDocument.Decoration.init(rawValue:))
    let link = (attrs[.link] as? URL)?.absoluteString ?? attrs[.link] as? String
    return .init(
      text: text, decorations: Set(flags), link: link,
      linkMode: (attrs[.linkMode] as? String).flatMap(NoteDocument.LinkMode.init(rawValue:)))
  }

  func load(_ document: NoteDocument) {
    compositionStyle = nil
    externalUpdate = true
    defer { externalUpdate = false }
    let selected = selectedRange()
    let result = NSMutableAttributedString()
    let rows = document.lines
    let title = titleAttributes
    for (i, paragraph) in rows.enumerated() {
      // The first line is the title: plain text in the title's style.
      if i == 0 {
        result.append(NSAttributedString(string: paragraph.text, attributes: title))
      } else {
        for span in paragraph.runs {
          result.append(
            NSAttributedString(string: span.text, attributes: attributes(paragraph.style, span)))
        }
      }
      if i + 1 < rows.count {
        result.append(
          NSAttributedString(
            string: "\n",
            attributes: i == 0 ? title : attributes(paragraph.style, .init(text: ""))))
      }
    }
    finalStyle = rows.last?.style ?? .init()
    blockSpacing.finalStyle = finalStyle
    blockSpacing.titleAttributes = title
    blockSpacing.titleSpacingBefore = Self.titleSpacingBefore
    blockLayout?.finalStyle = finalStyle
    blockLayout?.titleFont = titleFont
    blockLayout?.titleTop = Self.titleSpacingBefore
    cachedLineRanges = nil
    textStorage?.setAttributedString(result)
    lastTitle = rows.first?.text ?? ""
    lastBody = NoteDocument()
    if rows.count > 1 { lastBody.lines = Array(rows.dropFirst()) }
    let start = min(selected.location, result.length)
    setSelectedRange(NSRange(location: start, length: min(selected.length, result.length - start)))
    syncTypingStyle()
    scheduleControlsUpdate()
    needsDisplay = true
  }

  // MARK: Code block controls

  private var blockControls: [String: BlockCopyButton] = [:]
  private var controlsUpdatePending = false

  func scheduleControlsUpdate() {
    guard !controlsUpdatePending else { return }
    controlsUpdatePending = true
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      controlsUpdatePending = false
      updateBlockControls()
    }
  }

  /// Code and quote blocks as ranges of line indices, found from the cached line ranges.
  private func blockLines() -> [(style: NoteDocument.Style, lines: ClosedRange<Int>)] {
    let positions = lineRanges
    var result: [(style: NoteDocument.Style, lines: ClosedRange<Int>)] = []
    var i = 0
    while i < positions.count {
      let style = paragraphStyle(at: positions[i].location)
      guard style.isBlock else {
        i += 1
        continue
      }
      var end = i
      while end + 1 < positions.count,
        NoteDocument.sameBlock(style, paragraphStyle(at: positions[end + 1].location))
      {
        end += 1
      }
      result.append((style, i...end))
      i = end + 1
    }
    return result
  }

  private func updateBlockControls() {
    guard let layoutManager, let textContainer else { return }
    let positions = lineRanges
    let length = (string as NSString).length
    var seen = Set<String>()
    var blocks = 0
    for block in blockLines() {
      let first = positions[block.lines.lowerBound]
      let line =
        first.location < length
        ? layoutManager.lineFragmentRect(
          forGlyphAt: layoutManager.glyphIndexForCharacter(at: first.location), effectiveRange: nil)
        : layoutManager.extraLineFragmentRect
      let key: String
      let copy: () -> String
      // Code and quotes copy the same way: the text of the block's lines.
      key = "block:\(blocks)"
      blocks += 1
      let range = block.lines
      copy = { [weak self] in
        let rows = self?.readDocument().lines ?? []
        return rows.indices.filter { range.contains($0) }.map { rows[$0].text }
          .joined(separator: "\n")
      }
      seen.insert(key)
      let button: BlockCopyButton
      if let existing = blockControls[key] {
        button = existing
      } else {
        button = BlockCopyButton()
        addSubview(button)
        blockControls[key] = button
      }
      button.contentTintColor = block.style.isCode ? theme.secondary : theme.quoteBar
      button.onCopy = { [weak button] in
        NSPasteboard.general.clearContents()
        if NSPasteboard.general.setString(copy(), forType: .string) { button?.showCopied() }
      }
      let size = button.fittingSize
      let origin = textContainerOrigin
      // The first line box starts with the block's margin, then its padding.
      let top = origin.y + line.minY + Self.blockMargin + Self.blockPadding
      let right = origin.x + textContainer.size.width
      button.frame =
        NSRect(
          x: right - size.width - 6, y: top + (CGFloat(metrics.lineHeight) - size.height) / 2,
          width: size.width, height: size.height
        ).integral
    }
    for (key, button) in Array(blockControls) where !seen.contains(key) {
      button.removeFromSuperview()
      blockControls[key] = nil
    }
  }

  private var cachedLineRanges: [NSRange]?
  private var cachedLineRangesVersion = -1

  /// Line ranges without their line breaks, rebuilt only after the characters change.
  private var lineRanges: [NSRange] {
    if let cachedLineRanges, cachedLineRangesVersion == blockSpacing.version {
      return cachedLineRanges
    }
    let ranges = computeLineRanges()
    cachedLineRanges = ranges
    cachedLineRangesVersion = blockSpacing.version
    return ranges
  }

  private func computeLineRanges() -> [NSRange] {
    let source = string as NSString
    var ranges = [NSRange]()
    var start = 0
    repeat {
      var end = 0
      var contentEnd = 0
      source.getLineStart(
        nil, end: &end, contentsEnd: &contentEnd, for: NSRange(location: start, length: 0))
      ranges.append(NSRange(location: start, length: contentEnd - start))
      if end == source.length {
        if end > contentEnd { ranges.append(NSRange(location: end, length: 0)) }
        break
      }
      start = end
    } while start <= source.length
    return ranges
  }

  private func paragraphStyle(at start: Int) -> NoteDocument.Style {
    guard let storage = textStorage, start < storage.length else { return finalStyle }
    return style(storage.attributes(at: start, effectiveRange: nil))
  }

  func readDocument() -> NoteDocument {
    var document = NoteDocument()
    guard let storage = textStorage else { return document }
    let source = storage.string as NSString
    document.lines = lineRanges.map { range in
      var paragraph = NoteDocument.Line(style: paragraphStyle(at: range.location))
      storage.enumerateAttributes(in: range) { attrs, range, _ in
        let span = self.run(source.substring(with: range), attrs)
        if let last = paragraph.runs.last, last.decorations == span.decorations,
          last.link == span.link, last.linkMode == span.linkMode
        {
          paragraph.runs[paragraph.runs.count - 1].text += span.text
        } else {
          paragraph.runs.append(span)
        }
      }
      return paragraph
    }
    return document
  }

  func syncTypingStyle() {
    guard !hasMarkedText() else { return }
    applyTypingStyle()
  }

  private func applyTypingStyle() {
    guard let storage = textStorage else { return }
    let offset = min(selectedRange().location, storage.length)
    let line = (string as NSString).lineRange(for: NSRange(location: offset, length: 0))
    if line.location == 0 {
      typingAttributes = titleAttributes
      return
    }
    let current = paragraphStyle(at: line.location)
    var span = NoteDocument.Run(text: "")
    if offset > line.location {
      span = run("", storage.attributes(at: offset - 1, effectiveRange: nil))
    }
    var typing = attributes(current, span)
    // Text typed here, IME marked text included, starts with the block's spacing.
    if let para = (typing[.paragraphStyle] as? NSParagraphStyle)?.mutableCopy()
      as? NSMutableParagraphStyle
    {
      let styles = ParagraphStyles(storage: storage, finalStyle: finalStyle)
      let spacing = styles.spacing(of: styles.paragraph(at: line.location))
      para.paragraphSpacingBefore = spacing.before
      para.paragraphSpacing = spacing.after
      typing[.paragraphStyle] = para
    }
    if offset > line.location {
      var linkedRange = NSRange()
      if storage.attribute(
        .link, at: offset - 1, longestEffectiveRange: &linkedRange,
        in: NSRange(location: 0, length: storage.length)) != nil,
        offset == NSMaxRange(linkedRange)
      {
        typing.removeValue(forKey: .link)
        typing.removeValue(forKey: .linkMode)
      }
    }
    typingAttributes = typing
  }

  override func paste(_ sender: Any?) {
    guard let value = NSPasteboard.general.string(forType: .string) else { return }
    if replaceAcrossSelections(with: value) { return }
    if selectionInTitle, selectedRanges.count == 1 {
      if value.contains(where: \.isNewline) {
        pasteIntoTitle(value)
      } else {
        insertText(value, replacementRange: selectedRange())
      }
      return
    }
    if pasteConverted(value) { return }
    insertText(value, replacementRange: selectedRange())
  }

  /// Paste and Match Style keeps the text exactly as copied, without converting markup.
  override func pasteAsPlainText(_ sender: Any?) {
    guard let value = NSPasteboard.general.string(forType: .string) else { return }
    if !replaceAcrossSelections(with: value) {
      insertText(value, replacementRange: selectedRange())
    }
  }

  /// Inserts pasted text above the body, converting markup like a paste does.
  func insertAtBodyStart(_ text: String) {
    moveToBody()
    let start = selectedRange().location
    if pasteConverted(text) { return }
    let positions = lineRanges
    let bodyIsEmpty = positions.count == 2 && positions[1].length == 0
    let separator = bodyIsEmpty ? "" : "\n"
    insertText(text + separator, replacementRange: NSRange(location: start, length: 0))
    setSelectedRange(NSRange(location: start + (text as NSString).length, length: 0))
  }

  /// Pastes Markdown or Scrapbox text as formatted paragraphs. Returns false to paste as is.
  private func pasteConverted(_ value: String) -> Bool {
    guard !hasMarkedText(), selectedRanges.count == 1, insertionCarets.isEmpty,
      let format = PasteImport.detect(value)
    else { return false }
    let positions = lineRanges
    let selection = selectedRange()
    guard let first = positions.lastIndex(where: { $0.location <= selection.location }),
      let last = positions.lastIndex(where: { $0.location <= NSMaxRange(selection) }), first > 0
    else { return false }
    var document = readDocument()
    var rows = document.lines
    let style = rows[first].style
    // Inside a code block, text is code: paste it unchanged.
    guard !style.isCode, !rows[last].style.isCode else { return false }
    var parsed = PasteImport.lines(from: value, as: format)
    guard !parsed.isEmpty else { return false }
    // Pasted into a list item, top-level items become its siblings.
    if style.depth > 0 {
      parsed = parsed.map { row in
        var row = row
        row.style.depth = row.style.depth == 0 ? style.depth : row.style.depth + style.depth - 1
        return row
      }
    }
    let start = selection.location - positions[first].location
    let end = NSMaxRange(selection) - positions[last].location
    let prefix = PasteImport.slice(rows[first].runs, 0..<start)
    let suffix = PasteImport.slice(rows[last].runs, end..<rows[last].text.utf16.count)
    var replacement: [NoteDocument.Line] = []
    let caretRow: Int
    let caretColumn: Int
    if parsed.count == 1, parsed[0].style == NoteDocument.Style() {
      // Inline markup only: keep the line and its style.
      let inserted = PasteImport.merge(prefix + parsed[0].runs)
      replacement = [
        NoteDocument.Line(style: style, runs: PasteImport.merge(inserted + suffix))
      ]
      caretRow = 0
      caretColumn = inserted.reduce(0) { $0 + $1.text.utf16.count }
    } else {
      if !prefix.isEmpty { replacement.append(NoteDocument.Line(style: style, runs: prefix)) }
      replacement += parsed
      caretRow = replacement.count - 1
      caretColumn = replacement[caretRow].text.utf16.count
      if !suffix.isEmpty {
        replacement.append(NoteDocument.Line(style: rows[last].style, runs: suffix))
      }
    }
    rows.replaceSubrange(first...last, with: replacement)
    document.lines = rows
    let offset =
      rows.prefix(first + caretRow).reduce(0) { $0 + $1.text.utf16.count + 1 } + caretColumn
    restore(document, selection: NSRange(location: offset, length: 0))
    scrollRangeToVisible(selectedRange())
    return true
  }

  override func insertText(_ insertString: Any, replacementRange: NSRange) {
    if replacementRange.location == NSNotFound, let value = insertString as? String,
      replaceAcrossSelections(with: value)
    {
      return
    }
    // Committing a composition: the committed text keeps the composition's line style.
    let marked = hasMarkedText() ? markedRange() : nil
    super.insertText(insertString, replacementRange: replacementRange)
    if let marked {
      let text = (insertString as? NSAttributedString)?.string ?? insertString as? String ?? ""
      restyleComposition(NSRange(location: marked.location, length: (text as NSString).length))
      compositionStyle = nil
      applyTypingStyle()
    }
    applyPendingTheme()
  }

  override func setSelectedRanges(
    _ ranges: [NSValue], affinity: NSSelectionAffinity, stillSelecting flag: Bool
  ) {
    insertionCarets.removeAll()
    super.setSelectedRanges(ranges, affinity: affinity, stillSelecting: flag)
    needsDisplay = true
  }

  private func replaceAcrossSelections(with value: String, deleting: Selector? = nil) -> Bool {
    let active = insertionCarets.isEmpty ? selectedRanges : insertionCarets
    guard !hasMarkedText(), active.count > 1, let storage = textStorage else {
      return false
    }
    let text = string as NSString
    var ranges = active.map(\.rangeValue).sorted { $0.location < $1.location }
    if let deleting {
      ranges = ranges.map { range in
        guard range.length == 0 else { return range }
        let offset = deleting == #selector(deleteBackward(_:)) ? range.location - 1 : range.location
        guard offset >= 0, offset < text.length else { return range }
        let part = text.rangeOfComposedCharacterSequence(at: offset)
        return text.substring(with: part).contains(where: \.isNewline) ? range : part
      }
    }
    var edits: [NSRange] = []
    for range in ranges {
      if let last = edits.last, NSMaxRange(last) > range.location {
        edits[edits.count - 1] = NSUnionRange(last, range)
      } else {
        edits.append(range)
      }
    }
    guard
      shouldChangeText(
        inRanges: edits.map(NSValue.init(range:)),
        replacementStrings: Array(repeating: value, count: edits.count))
    else { return true }

    let attributes = edits.map { range in
      range.location < storage.length
        ? storage.attributes(at: range.location, effectiveRange: nil) : typingAttributes
    }
    storage.beginEditing()
    for index in edits.indices.reversed() {
      storage.replaceCharacters(
        in: edits[index], with: NSAttributedString(string: value, attributes: attributes[index]))
    }
    storage.endEditing()
    var delta = 0
    var cursors: [NSValue] = []
    for edit in edits {
      let location = edit.location + delta + value.utf16.count
      let cursor = NSValue(range: NSRange(location: location, length: 0))
      if cursors.last != cursor { cursors.append(cursor) }
      delta += value.utf16.count - edit.length
    }
    selectedRanges = cursors
    didChangeText()
    if selectedRanges.count == 1 && cursors.count > 1 {
      insertionCarets = cursors
      needsDisplay = true
    }
    return true
  }

  override func deleteForward(_ sender: Any?) {
    if !replaceAcrossSelections(with: "", deleting: #selector(deleteForward(_:))) {
      super.deleteForward(sender)
    }
  }

  /// Emptying a composition can leave the caret on the empty last line laid out with the
  /// previous line's style (left of a list bullet). Restore the line's style and lay that
  /// line out again.
  private func settleEmptyComposition() {
    guard markedRange().length == 0 else { return }
    applyTypingStyle()
    if let layoutManager, let textStorage, textStorage.length > 0 {
      layoutManager.invalidateLayout(
        forCharacterRange: NSRange(location: textStorage.length - 1, length: 1),
        actualCharacterRange: nil)
    }
    needsDisplay = true
    updateInsertionPointStateAndRestartTimer(true)
  }

  /// Keys that carry a line's style on its characters.
  private static let lineStyleKeys: [NSAttributedString.Key] = [
    .font, .paragraphStyle, .foregroundColor, .baselineOffset, .depth, .number, .codeBlock,
    .quote, .decorations,
  ]

  override func setMarkedText(
    _ string: Any, selectedRange: NSRange, replacementRange: NSRange
  ) {
    // When a composition starts, or resumes after being emptied, AppKit styles the new
    // marked text like the character before it (the previous line's line break), not like
    // the line being typed on. Note this line's style first and give it to the marked text.
    // An emptied composition resuming at the same place keeps its style; anywhere else
    // (after leaving a code block, say) the composition takes that line's style.
    let location = markedRange().length == 0 ? self.selectedRange().location : nil
    if let location, compositionStyle?.location != location {
      applyTypingStyle()
      compositionStyle = (location, typingAttributes)
    }
    super.setMarkedText(string, selectedRange: selectedRange, replacementRange: replacementRange)
    restyleComposition(markedRange())
    settleEmptyComposition()
  }

  /// The style of the line a composition started on, and where it started, kept until the
  /// composition ends.
  private var compositionStyle: (location: Int, attributes: [NSAttributedString.Key: Any])?

  /// Gives composed characters the style of the line they are typed on.
  private func restyleComposition(_ range: NSRange) {
    guard let style = compositionStyle?.attributes, range.length > 0, let textStorage,
      NSMaxRange(range) <= textStorage.length
    else { return }
    textStorage.beginEditing()
    for key in Self.lineStyleKeys {
      if let value = style[key] {
        textStorage.addAttribute(key, value: value, range: range)
      } else {
        textStorage.removeAttribute(key, range: range)
      }
    }
    textStorage.endEditing()
  }

  override func unmarkText() {
    super.unmarkText()
    compositionStyle = nil
    settleEmptyComposition()
    refreshAutomaticLinks()
    applyPendingTheme()
    coordinator?.sourceChanged(self)
  }

  private func change(_ transform: (inout NoteDocument, ClosedRange<Int>) -> Void) {
    guard !hasMarkedText() else { return }
    let selection = selectedRange()
    let ranges = lineRanges
    let first = ranges.lastIndex { $0.location <= selection.location } ?? 0
    let last =
      ranges.lastIndex { $0.location <= max(selection.location, NSMaxRange(selection) - 1) }
      ?? first
    let old = readDocument()
    var new = old
    transform(&new, first...last)
    guard new != old else { return }
    restore(new, selection: selection)
  }

  private func restore(_ document: NoteDocument, selection: NSRange) {
    restore(document, selections: [NSValue(range: selection)])
  }

  private func restore(_ document: NoteDocument, selections: [NSValue]) {
    let previous = readDocument()
    let previousSelections = selectedRanges
    undoManager?.registerUndo(withTarget: self) {
      $0.restore(previous, selections: previousSelections)
    }
    load(document)
    let length = (string as NSString).length
    selectedRanges = selections.map {
      let range = $0.rangeValue
      let start = min(length, range.location)
      return NSValue(range: NSRange(location: start, length: min(range.length, length - start)))
    }
    refreshAutomaticLinks()
    syncTypingStyle()
    coordinator?.sourceChanged(self)
  }

  private func indent(_ amount: Int) {
    guard !hasMarkedText(), selectedRanges.count == 1 else { return }
    let selection = selectedRange()
    let positions = lineRanges
    guard let first = positions.lastIndex(where: { $0.location <= selection.location }) else {
      return
    }
    // The title line is never indented.
    guard first > 0 else { return }
    let lastCharacter = max(selection.location, NSMaxRange(selection) - 1)
    let last = positions.lastIndex { $0.location <= lastCharacter } ?? first
    var document = readDocument()
    var rows = document.lines
    let end = document.subtreeEnd(at: last)
    let depth = rows[first].style.depth
    guard rows[first..<end].allSatisfy({ $0.style.depth >= depth }) else { return }
    if amount < 0 && depth == 0 { return }
    if amount > 0 {
      let maxDepth = first == 0 ? 1 : rows[first - 1].style.depth + 1
      guard depth < maxDepth else {
        return
      }
    }

    var target = first
    // The title line is never a parent. A line returning to the root stays where it is.
    if amount < 0, depth > 1,
      let parent = rows[1..<first].lastIndex(where: { $0.style.depth < depth })
    {
      // Keep the remaining siblings under their original parent.
      target = document.subtreeEnd(at: parent) - (end - first)
    }
    var block = Array(rows[first..<end])
    for i in block.indices {
      block[i].style.depth += amount
      if block[i].style.depth == 0 { block[i].style.number = nil }
    }
    rows.removeSubrange(first..<end)
    rows.insert(contentsOf: block, at: target)
    document.lines = rows
    let start = rows.prefix(target).reduce(0) { $0 + $1.text.utf16.count + 1 }
    restore(
      document,
      selection: NSRange(
        location: start + selection.location - positions[first].location, length: selection.length))
  }

  override func insertTab(_ sender: Any?) {
    if !hasMarkedText(), selectedRanges.count == 1, selectionInTitle {
      moveToBody()
      return
    }
    if !hasMarkedText(), selectedRanges.count == 1,
      let line = lineRanges.last(where: { $0.location <= selectedRange().location }),
      paragraphStyle(at: line.location).isBlock
    {
      // In code and quotes Tab types a tab instead of changing the indent level.
      insertText("\t", replacementRange: selectedRange())
    } else {
      indent(1)
    }
  }
  /// Shift-Tab moves a line up one level but never takes it out of its list.
  override func insertBacktab(_ sender: Any?) {
    guard selectedRanges.count == 1, !hasMarkedText(),
      let line = lineRanges.last(where: { $0.location <= selectedRange().location })
    else { return }
    // In a quote or code block, Shift-Tab turns the line back into an ordinary line.
    if paragraphStyle(at: line.location).isBlock {
      change { document, selected in
        for i in selected where i > 0 && document.lines[i].style.isBlock {
          document.lines[i].style.kind = .text
        }
      }
      syncTypingStyle()
      return
    }
    guard paragraphStyle(at: line.location).depth > 1 else { return }
    indent(-1)
  }

  override func deleteBackward(_ sender: Any?) {
    if replaceAcrossSelections(with: "", deleting: #selector(deleteBackward(_:))) { return }
    let selection = selectedRange()
    if !hasMarkedText(), selectedRanges.count == 1, selection.length == 0 {
      let positions = lineRanges
      guard let index = positions.firstIndex(where: { $0.location == selection.location }) else {
        super.deleteBackward(sender)
        return
      }
      if positions[index].length == 0, positions.count > 1 {
        deleteEmptyLine(at: index, positions: positions)
        return
      }
      let current = paragraphStyle(at: selection.location)
      if current.depth > 0 && !current.isCode && index > 0 {
        joinWithPreviousLine(at: index, positions: positions)
        return
      }
    }
    super.deleteBackward(sender)
  }

  /// Backspace at the start of a list item joins it onto the end of the line above, keeping
  /// that line's style, as in a plain text editor. Lines below keep their levels.
  private func joinWithPreviousLine(at index: Int, positions: [NSRange]) {
    var document = readDocument()
    var rows = document.lines
    let caret = NSMaxRange(positions[index - 1])
    rows[index - 1].runs += rows[index].runs
    rows.remove(at: index)
    document.lines = rows
    restore(document, selection: NSRange(location: caret, length: 0))
  }

  private func deleteEmptyLine(at index: Int, positions: [NSRange]) {
    var document = readDocument()
    var rows = document.lines
    let end = document.subtreeEnd(at: index)
    let joinsSection =
      rows[index].style.depth == 0
      && rows[..<index].last(where: { $0.style.depth == 0 })?.style.isHeading == true
    if !joinsSection {
      for child in (index + 1)..<end {
        rows[child].style.depth -= 1
        if rows[child].style.depth == 0 { rows[child].style.number = nil }
      }
    }
    rows.remove(at: index)
    document.lines = rows
    let caret = index == 0 ? 0 : NSMaxRange(positions[index - 1])
    restore(document, selection: NSRange(location: caret, length: 0))
  }

  override func insertNewline(_ sender: Any?) {
    if replaceAcrossSelections(with: "\n") { return }
    guard !hasMarkedText(), selectedRanges.count == 1 else {
      super.insertNewline(sender)
      return
    }
    let selection = selectedRange()
    let positions = lineRanges
    guard let index = positions.lastIndex(where: { $0.location <= selection.location }) else {
      return
    }
    if index == 0 {
      // Enter on the title moves into the body.
      moveToBody()
      return
    }
    let line = positions[index]
    let current = paragraphStyle(at: line.location)
    if current.depth > 0, !current.isCode, !current.isQuote, line.length == 0,
      NSMaxRange(selection) <= NSMaxRange(line)
    {
      // Enter on an empty list item moves it up one level, in place; on the first level
      // it leaves the list and returns to the root.
      var document = readDocument()
      var rows = document.lines
      let end = document.subtreeEnd(at: index)
      let step = current.depth >= 2 ? 1 : current.depth
      for child in (index + 1)..<end { rows[child].style.depth -= step }
      var caret = line.location
      if step == current.depth {
        // Back at the root, a blank line separates the list's group from the next one,
        // and the caret goes to a fresh line below it.
        rows[index].style = NoteDocument.Style()
        rows.insert(NoteDocument.Line(), at: index + 1)
        caret += 1
      } else {
        rows[index].style.depth -= step
        rows[index].style.number = nil
      }
      document.lines = rows
      restore(document, selection: NSRange(location: caret, length: 0))
      return
    }
    let startsBlock =
      current.depth == 0 && !current.isCode && !current.isQuote && line.length > 0
    if startsBlock && NSMaxRange(selection) <= NSMaxRange(line) {
      startChild(splitAtCursor: true)
      return
    }
    var next = current
    if let number = next.number, number < Int.max { next.number = number + 1 }
    super.insertNewline(sender)
    guard selectedRange().location == selection.location + 1 else { return }
    // The new line takes only its line style; nothing of the previous line's character
    // formatting carries over. Rebuilding from the document applies exactly that, and keeps
    // the style of an empty last line (which has no characters to hold it) current.
    var document = readDocument()
    guard index + 1 < document.lines.count else { return }
    document.lines[index + 1].style = next
    restore(document, selection: selectedRange())
  }

  override func cancelOperation(_ sender: Any?) {
    if selectedRanges.count > 1 || !insertionCarets.isEmpty {
      setSelectedRange(selectedRange())
    } else {
      super.cancelOperation(sender)
    }
  }

  private func startChild(splitAtCursor: Bool) {
    guard selectedRanges.count == 1 else { return }
    let selection = selectedRange()
    let positions = lineRanges
    guard let index = positions.lastIndex(where: { $0.location <= selection.location }) else {
      return
    }
    var doc = readDocument()
    var rows = doc.lines
    var row = rows[index]
    guard row.style.depth == 0, !row.style.isCode, !row.text.isEmpty else { return }
    let split =
      splitAtCursor ? selection.location - positions[index].location : row.text.utf16.count
    let suffix = split + (splitAtCursor ? selection.length : 0)
    var consumed = 0
    var left: [NoteDocument.Run] = []
    var right: [NoteDocument.Run] = []
    for span in row.runs {
      let text = span.text as NSString
      let offset = min(text.length, max(0, split - consumed))
      if offset > 0 {
        var part = span
        part.text = text.substring(to: offset)
        left.append(part)
      }
      let trailing = min(text.length, max(0, suffix - consumed))
      if trailing < text.length {
        var part = span
        part.text = text.substring(from: trailing)
        right.append(part)
      }
      consumed += text.length
    }
    row.runs = left
    row.style.kind = .text
    row.style.number = nil
    rows[index] = row
    let child = NoteDocument.Line(style: .init(depth: row.style.depth + 1), runs: right)
    rows.insert(child, at: index + 1)
    doc.lines = rows
    restore(doc, selection: NSRange(location: positions[index].location + split + 1, length: 0))
    syncTypingStyle()
  }

  override func performKeyEquivalent(with event: NSEvent) -> Bool {
    if window?.firstResponder === self, handleShortcut(event) { return true }
    return super.performKeyEquivalent(with: event)
  }

  override func keyDown(with event: NSEvent) {
    if !handleShortcut(event) { super.keyDown(with: event) }
  }

  private func handleShortcut(_ event: NSEvent) -> Bool {
    guard !hasMarkedText() else { return false }
    let mods = event.modifierFlags.intersection([.command, .control, .option, .shift])
    // Some layouts switch mappings while Command is down (for example Dvorak–QWERTY ⌘).
    if mods == [.control, .command],
      event.characters(byApplyingModifiers: .command)?.lowercased() == "c"
    {
      toggleCodeBlock()
      return true
    }
    let key = event.characters?.lowercased()
    if mods == .command {
      switch key {
      case "d": selectOccurrences(all: false)
      case "l": selectOutlineLine()
      case "b": applyKeyboardDecoration(.bold)
      case "i": applyKeyboardDecoration(.italic)
      case "k": editSelectionLink()
      case "[": indent(-1)
      case "]": indent(1)
      default: return handleCommandReturn(event)
      }
      return true
    }
    if mods == [.command, .shift], key == "l" {
      selectOccurrences(all: true)
      return true
    }
    if mods == .option || mods == [.option, .shift], event.keyCode == 48 {
      cycleLineKind(backward: mods.contains(.shift))
      return true
    }
    if mods == [.option, .shift], [125, 126].contains(event.keyCode) {
      duplicateBlock(down: event.keyCode == 125)
      return true
    }
    if mods == .control && [123, 124].contains(event.keyCode) {
      indent(event.keyCode == 124 ? 1 : -1)
      return true
    }
    if (mods == .control || mods == .option) && [125, 126].contains(event.keyCode) {
      moveLines(down: event.keyCode == 125)
      return true
    }
    return false
  }

  func toggleCodeBlock() {
    guard !hasMarkedText(), selectedRanges.count == 1, insertionCarets.isEmpty else { return }
    let positions = lineRanges
    let selection = selectedRange()
    guard let index = positions.lastIndex(where: { $0.location <= selection.location }) else {
      return
    }
    var document = readDocument()
    var rows = document.lines
    let current = rows[index]
    let start: Int
    if current.style.isCode {
      var end = index + 1
      while end < rows.count && NoteDocument.sameCodeBlock(current.style, rows[end].style) {
        end += 1
      }
      let following = NoteDocument.Line(style: .init(depth: current.style.depth))
      if end < rows.count, rows[end].text.isEmpty, rows[end].style == following.style {
        start = end
      } else {
        rows.insert(following, at: end)
        start = end
      }
    } else {
      let end = document.subtreeEnd(at: index)
      // A code block is lines of the current depth, root included.
      let depth = index == 0 ? 0 : current.style.depth
      let block = [NoteDocument.Line(style: .init(depth: depth, kind: .code))]
      let at: Int
      if index == 0 {
        // A block started on the title goes right below it.
        at = 1
      } else if current.text.isEmpty && end == index + 1 {
        // An empty line becomes the block.
        rows.remove(at: index)
        at = index
      } else {
        // Otherwise the block follows the line and the deeper lines under it.
        at = end
      }
      rows.insert(contentsOf: block, at: at)
      start = at
    }
    document.lines = rows
    let offset = rows.prefix(start).reduce(0) { $0 + $1.text.utf16.count + 1 }
    restore(document, selection: NSRange(location: offset, length: 0))
    scrollRangeToVisible(selectedRange())
  }

  /// Option-Tab turns the caret's line (or the selected lines) from text into a quote, then
  /// code, then back to text; Option-Shift-Tab goes the other way.
  func cycleLineKind(backward: Bool) {
    guard !hasMarkedText(), selectedRanges.count == 1, insertionCarets.isEmpty else { return }
    let positions = lineRanges
    let selection = selectedRange()
    guard var first = positions.lastIndex(where: { $0.location <= selection.location }) else {
      return
    }
    let lastCharacter = max(selection.location, NSMaxRange(selection) - 1)
    let last = positions.lastIndex { $0.location <= lastCharacter } ?? first
    // The title line keeps its kind.
    first = max(first, 1)
    guard first <= last, first < positions.count else { return }
    var document = readDocument()
    var rows = document.lines
    let style = rows[first].style
    let order: [NoteDocument.Kind] = [.text, .quote, .code]
    let current = order.firstIndex(of: style.kind) ?? 0
    let next = order[(current + (backward ? order.count - 1 : 1)) % order.count]
    let depth = rows[first].style.depth
    for i in first...last {
      rows[i].style.kind = next
      if next != .text {
        // One block: every line at the first line's depth, without list numbers.
        rows[i].style.depth = depth
        rows[i].style.number = nil
      }
    }
    document.lines = rows
    restore(document, selection: selection)
  }

  func toggleQuote() {
    let positions = lineRanges
    let selection = selectedRange()
    if selection.length == 0, selectedRanges.count == 1, insertionCarets.isEmpty,
      let index = positions.lastIndex(where: { $0.location <= selection.location }),
      paragraphStyle(at: positions[index].location).isQuote
    {
      exitQuote(at: index)
      return
    }
    change { document, selected in
      let rows = selected.filter { $0 > 0 && !document.lines[$0].style.isCode }
      let quoted = !rows.isEmpty && rows.allSatisfy { document.lines[$0].style.isQuote }
      for row in rows { document.lines[row].style.kind = quoted ? .text : .quote }
    }
    syncTypingStyle()
  }

  // Like leaving a code block: continue on a plain line after the whole quote.
  private func exitQuote(at index: Int) {
    var document = readDocument()
    var rows = document.lines
    let current = rows[index].style
    var end = index + 1
    while end < rows.count && rows[end].style.isQuote && rows[end].style.depth == current.depth {
      end += 1
    }
    let following = NoteDocument.Line(style: .init(depth: current.depth))
    if !(end < rows.count && rows[end].text.isEmpty && rows[end].style == following.style) {
      rows.insert(following, at: end)
    }
    document.lines = rows
    let offset = rows.prefix(end).reduce(0) { $0 + $1.text.utf16.count + 1 }
    restore(document, selection: NSRange(location: offset, length: 0))
    syncTypingStyle()
    scrollRangeToVisible(selectedRange())
  }

  private func handleCommandReturn(_ event: NSEvent) -> Bool {
    guard [36, 76].contains(event.keyCode) else { return false }
    guard selectedRanges.count == 1, insertionCarets.isEmpty else { return true }
    let positions = lineRanges
    guard let index = positions.lastIndex(where: { $0.location <= selectedRange().location })
    else { return true }
    let style = paragraphStyle(at: positions[index].location)
    if index == 0 {
      moveToBody()
    } else if style.isCode {
      toggleCodeBlock()
    } else if style.isQuote {
      exitQuote(at: index)
    } else if style.depth == 0 {
      startChild(splitAtCursor: false)
    } else if style.depth == 1 {
      splitOutlineSection(at: index)
    }
    return true
  }

  private func splitOutlineSection(at index: Int) {
    var document = readDocument()
    var rows = document.lines
    guard let parent = rows[..<index].last(where: { $0.style.depth == 0 }),
      parent.style.isHeading
    else { return }

    let end = document.subtreeEnd(at: index)
    // The split opens a new heading; the items after it form that heading's group.
    let heading = NoteDocument.Line(style: .init())
    let titleIndex: Int
    if rows[index].text.isEmpty {
      // The old children become direct children of the new heading.
      for child in (index + 1)..<end { rows[child].style.depth -= 1 }
      rows[index] = heading
      titleIndex = index
    } else {
      rows.insert(heading, at: end)
      titleIndex = end
    }
    document.lines = rows
    let offset = rows.prefix(titleIndex).reduce(0) { $0 + $1.text.utf16.count + 1 }
    restore(document, selection: NSRange(location: offset, length: 0))
    scrollRangeToVisible(selectedRange())
  }

  private func selectOutlineLine() {
    let selection = selectedRange()
    let positions = lineRanges
    guard let first = positions.lastIndex(where: { $0.location <= selection.location }) else {
      return
    }
    let lastCharacter = max(selection.location, NSMaxRange(selection) - 1)
    let last = positions.lastIndex { $0.location <= lastCharacter } ?? first
    let end =
      last + 1 < positions.count ? positions[last + 1].location : NSMaxRange(positions[last])
    setSelectedRange(
      NSRange(location: positions[first].location, length: end - positions[first].location))
  }

  private func selectOccurrences(all: Bool) {
    let text = string as NSString
    let selection = selectedRange()
    let seed =
      selection.length > 0
      ? selection : selectionRange(forProposedRange: selection, granularity: .selectByWord)
    guard seed.location != NSNotFound, seed.length > 0, NSMaxRange(seed) <= text.length else {
      return
    }
    let phrase = text.substring(with: seed)
    guard !phrase.contains(where: \.isNewline),
      !phrase.trimmingCharacters(in: .whitespaces).isEmpty
    else { return }
    if selection.length == 0 && !all {
      setSelectedRange(seed)
      scrollRangeToVisible(seed)
      return
    }

    var matches: [NSRange] = []
    var start = 0
    while start < text.length {
      let found = text.range(
        of: phrase, options: [.literal],
        range: NSRange(location: start, length: text.length - start))
      guard found.location != NSNotFound else { break }
      // A partial-word selection can overlap an earlier occurrence. Preserve the seed.
      if found == seed || NSIntersectionRange(found, seed).length == 0 {
        matches.append(found)
        start = NSMaxRange(found)
      } else {
        start = found.location < seed.location ? seed.location : NSMaxRange(seed)
      }
    }
    if all {
      selectedRanges = matches.map(NSValue.init(range:))
      return
    }
    let active = selectedRanges.map(\.rangeValue)
    let available = matches.filter { match in
      !active.contains { NSIntersectionRange($0, match).length > 0 }
    }
    let end = active.map(NSMaxRange).max() ?? NSMaxRange(seed)
    guard let next = available.first(where: { $0.location >= end }) ?? available.first else {
      return
    }
    selectedRanges = (active + [next]).sorted { $0.location < $1.location }.map(
      NSValue.init(range:))
    scrollRangeToVisible(next)
  }

  private func duplicateBlock(down: Bool) {
    guard selectedRanges.count == 1 else { return }
    let positions = lineRanges
    let selection = selectedRange()
    let first = positions.lastIndex { $0.location <= selection.location } ?? 0
    guard first > 0 else { return }
    let lastCharacter = max(selection.location, NSMaxRange(selection) - 1)
    let last = positions.lastIndex { $0.location <= lastCharacter } ?? first
    var document = readDocument()
    var rows = document.lines
    let end = document.subtreeEnd(at: last)
    let target = down ? end : first
    let block = Array(rows[first..<end])
    let start = rows.prefix(target).reduce(0) { $0 + $1.text.utf16.count + 1 }
    rows.insert(contentsOf: block, at: target)
    document.lines = rows
    restore(
      document,
      selection: NSRange(
        location: start + selection.location - positions[first].location, length: selection.length))
    scrollRangeToVisible(selectedRange())
  }

  private func moveLines(down: Bool) {
    guard selectedRanges.count == 1 else { return }
    var document = readDocument()
    let positions = lineRanges
    let selection = selectedRange()
    let first = positions.lastIndex { $0.location <= selection.location } ?? 0
    var last =
      positions.lastIndex { $0.location <= max(selection.location, NSMaxRange(selection) - 1) }
      ?? first
    var rows = document.lines
    let depth = rows[first].style.depth
    last = document.subtreeEnd(at: last) - 1
    guard rows[first...last].allSatisfy({ $0.style.depth >= depth }) else { return }
    var neighbor = down ? last + 1 : first - 1
    // Lines never move into or out of the title line.
    guard first > 0, neighbor > 0, positions.indices.contains(neighbor) else { return }
    if down {
      guard rows[neighbor].style.depth == depth else { return }
      neighbor = document.subtreeEnd(at: neighbor) - 1
    } else {
      while neighbor > 1 && rows[neighbor].style.depth > depth { neighbor -= 1 }
      guard rows[neighbor].style.depth == depth else { return }
    }
    let group = Array(rows[first...last])
    rows.removeSubrange(first...last)
    let target = down ? neighbor + 1 - group.count : neighbor
    rows.insert(contentsOf: group, at: target)
    let start = rows.prefix(target).reduce(0) { $0 + $1.text.utf16.count + 1 }
    document.lines = rows
    restore(
      document,
      selection: NSRange(
        location: start + selection.location - positions[first].location, length: selection.length))
  }

  // MARK: Links

  private static let linkDetector = try! NSDataDetector(
    types: NSTextCheckingResult.CheckingType.link.rawValue)

  override func didChangeText() {
    refreshAutomaticLinks()
    super.didChangeText()
  }

  /// Auto links carry provenance so editing a URL updates its destination, while explicit
  /// links and links the writer removed keep their intended behavior across saves.
  func refreshAutomaticLinks() {
    guard !externalUpdate, !hasMarkedText(), let storage = textStorage else { return }
    let source = storage.string as NSString
    let snapshot = storage.copy() as! NSAttributedString
    let whole = NSRange(location: 0, length: storage.length)
    externalUpdate = true
    defer { externalUpdate = false }
    storage.beginEditing()
    snapshot.enumerateAttribute(.linkMode, in: whole) { value, range, _ in
      if value as? String == NoteDocument.LinkMode.automatic.rawValue {
        storage.removeAttribute(.link, range: range)
        storage.removeAttribute(.linkMode, range: range)
      }
    }
    for match in Self.linkDetector.matches(in: source as String, range: whole) {
      guard let url = match.url, let scheme = url.scheme?.lowercased(),
        ["http", "https"].contains(scheme), LinkAddress.parse(url.absoluteString) != nil
      else { continue }
      var eligible = true
      storage.enumerateAttributes(in: match.range) { attrs, _, _ in
        let decorations = attrs[.decorations] as? [String] ?? []
        if attrs[.titleLine] as? Bool == true || attrs[.codeBlock] as? Bool == true
          || decorations.contains(NoteDocument.Decoration.code.rawValue)
          || attrs[.link] != nil
          || attrs[.linkMode] as? String == NoteDocument.LinkMode.suppressed.rawValue
        {
          eligible = false
        }
      }
      guard eligible else { continue }
      storage.addAttributes(
        [.link: url, .linkMode: NoteDocument.LinkMode.automatic.rawValue], range: match.range)
    }
    storage.endEditing()
    syncTypingStyle()
  }

  func linkEditingContext() -> LinkEditingContext? {
    guard !hasMarkedText(), selectedRanges.count == 1, let storage = textStorage else { return nil }
    let selection = selectedRange()
    let positions = lineRanges
    guard
      let index = positions.firstIndex(where: {
        selection.location >= $0.location && NSMaxRange(selection) <= NSMaxRange($0)
      }), index > 0, !paragraphStyle(at: positions[index].location).isCode
    else { return nil }
    var range = selection
    var address = ""
    // A caret inside a link, or any selection entirely within it, edits the whole link.
    let probes =
      selection.length == 0 ? [selection.location, selection.location - 1] : [selection.location]
    for offset in probes where offset >= positions[index].location && offset < storage.length {
      var linkedRange = NSRange()
      let value = storage.attribute(
        .link, at: offset, longestEffectiveRange: &linkedRange, in: positions[index])
      let candidate = (value as? URL)?.absoluteString ?? value as? String
      if let candidate, selection.location >= linkedRange.location,
        NSMaxRange(selection) <= NSMaxRange(linkedRange)
      {
        range = linkedRange
        address = candidate
        break
      }
    }
    return LinkEditingContext(
      range: range, label: (string as NSString).substring(with: range), address: address)
  }

  func applyLink(_ url: URL, to selection: NSRange) {
    applyInline(to: selection) { spans in
      for i in spans.indices {
        spans[i].link = url.absoluteString
        spans[i].linkMode = nil
      }
    }
  }

  func updateLink(in context: LinkEditingContext, label: String, url: URL?) {
    guard !hasMarkedText() else { return }
    if context.range.length == 0 {
      guard let url else { return }
      var attrs = typingAttributes
      attrs[.link] = url
      attrs.removeValue(forKey: .linkMode)
      insertText(
        NSAttributedString(string: label, attributes: attrs), replacementRange: context.range)
    } else {
      applyInline(to: context.range) { spans in
        if url != nil && label != context.label {
          var replacement = spans.first ?? .init(text: label)
          replacement.text = label
          spans = [replacement]
        }
        for index in spans.indices {
          spans[index].link = url?.absoluteString
          spans[index].linkMode = url == nil ? .suppressed : nil
        }
      }
    }
  }

  func perform(_ action: EditorCommand.Action) {
    switch action {
    case .codeBlock: toggleCodeBlock()
    case .quote: toggleQuote()
    case .link: editSelectionLink()
    case .decoration(let decoration): applyKeyboardDecoration(decoration)
    }
  }

  @objc func editSelectionLink() {
    guard let window, window.attachedSheet == nil, let context = linkEditingContext() else {
      return
    }
    let panel = NSPanel(
      contentRect: NSRect(x: 0, y: 0, width: 440, height: 220),
      styleMask: [.titled], backing: .buffered, defer: false)
    panel.title = context.address.isEmpty ? "リンクを追加" : "リンクを編集"
    let finish = { [weak window] in window?.endSheet(panel) }
    panel.contentView = NSHostingView(
      rootView: LinkEditorView(
        label: context.label, address: context.address, canRemove: !context.address.isEmpty,
        save: { [weak self] label, url in
          self?.updateLink(in: context, label: label, url: url)
          finish()
        },
        remove: { [weak self] in
          self?.updateLink(in: context, label: context.label, url: nil)
          finish()
        },
        cancel: { finish() }))
    window.beginSheet(panel) { _ in panel.contentView = nil }
  }

  override func menu(for event: NSEvent) -> NSMenu? {
    let menu = super.menu(for: event) ?? NSMenu()
    if linkEditingContext() != nil {
      menu.addItem(.separator())
      let item = NSMenuItem(
        title: "リンクを追加・編集…", action: #selector(editSelectionLink), keyEquivalent: "")
      item.target = self
      menu.addItem(item)
    }
    return menu
  }

  private func applyKeyboardDecoration(_ decoration: NoteDocument.Decoration) {
    let selections = selectedRanges
    let ranges = selections.map(\.rangeValue).filter { $0.length > 0 }
    if ranges.isEmpty {
      var style = run("", typingAttributes)
      if style.decorations.contains(decoration) {
        style.decorations.remove(decoration)
      } else {
        style.decorations.insert(decoration)
      }
      typingAttributes = attributes(self.style(typingAttributes), style)
      return
    }
    let positions = lineRanges
    var document = readDocument()
    var rows = document.lines
    let remove = ranges.allSatisfy { selection in
      var allDecorated = true
      textStorage?.enumerateAttribute(.decorations, in: selection) { value, part, stop in
        guard !(value as? [String] ?? []).contains(decoration.rawValue),
          positions.contains(where: { NSIntersectionRange($0, part).length > 0 })
        else { return }
        allDecorated = false
        stop.pointee = true
      }
      return allDecorated
    }
    for i in positions.indices {
      for selection in ranges {
        let part = NSIntersectionRange(positions[i], selection)
        guard part.length > 0 else { continue }
        let local = NSRange(location: part.location - positions[i].location, length: part.length)
        rows[i].runs = replacingRuns(rows[i].runs, in: local) { spans in
          for j in spans.indices {
            if remove {
              spans[j].decorations.remove(decoration)
            } else {
              spans[j].decorations.insert(decoration)
            }
          }
        }
      }
    }
    document.lines = rows
    restore(document, selections: selections)
  }

  private func applyInline(to selection: NSRange, transform: (inout [NoteDocument.Run]) -> Void) {
    guard selection.length > 0 else { return }
    let ranges = lineRanges
    guard let index = ranges.firstIndex(where: { NSIntersectionRange($0, selection) == selection })
    else { return }
    var doc = readDocument()
    let local = NSRange(
      location: selection.location - ranges[index].location, length: selection.length)
    doc.lines[index].runs = replacingRuns(
      doc.lines[index].runs, in: local, transform: transform)
    restore(doc, selection: selection)
  }

  private func replacingRuns(
    _ runs: [NoteDocument.Run], in selection: NSRange,
    transform: (inout [NoteDocument.Run]) -> Void
  ) -> [NoteDocument.Run] {
    var offset = 0
    var before = [NoteDocument.Run]()
    var inside = [NoteDocument.Run]()
    var after = [NoteDocument.Run]()
    for span in runs {
      let value = span.text as NSString
      let left = min(value.length, max(0, selection.location - offset))
      let right = min(value.length, max(0, NSMaxRange(selection) - offset))
      func slice(_ start: Int, _ end: Int) -> NoteDocument.Run {
        var copy = span
        copy.text = value.substring(with: NSRange(location: start, length: end - start))
        return copy
      }
      if left > 0 { before.append(slice(0, left)) }
      if right > left { inside.append(slice(left, right)) }
      if right < value.length { after.append(slice(right, value.length)) }
      offset += value.length
    }
    transform(&inside)
    return before + inside + after
  }

  /// Code backgrounds and quote bars reach into the gutter left of the text container,
  /// where the layout manager's drawing is clipped, so the view draws them.
  private func visibleBlocks(_ rect: NSRect) -> [(style: NoteDocument.Style, rect: NSRect)] {
    let origin = textContainerOrigin
    return (blockLayout?.blocks(in: rect.offsetBy(dx: -origin.x, dy: -origin.y)) ?? []).map {
      ($0.style, $0.rect.offsetBy(dx: origin.x, dy: origin.y))
    }
  }

  override func drawBackground(in rect: NSRect) {
    super.drawBackground(in: rect)
    theme.codeBackground.setFill()
    let blocks = visibleBlocks(rect)
    for block in blocks where block.style.isCode {
      NSBezierPath(roundedRect: block.rect, xRadius: 6, yRadius: 6).fill()
    }
    theme.quoteBackground.setFill()
    for block in blocks where block.style.isQuote && !block.style.isCode {
      NSBezierPath(roundedRect: block.rect, xRadius: 6, yRadius: 6).fill()
    }
    // The bar marks the block's left edge, in the padding before its text.
    theme.quoteBar.setFill()
    for block in blocks where block.style.isQuote && !block.style.isCode {
      let bar = NSRect(
        x: block.rect.minX, y: block.rect.minY, width: BlockMetrics.quoteBarWidth,
        height: block.rect.height)
      NSBezierPath(roundedRect: bar, xRadius: 1.5, yRadius: 1.5).fill()
    }
    let origin = textContainerOrigin
    blockLayout?.drawMarkers(in: rect.offsetBy(dx: -origin.x, dy: -origin.y), at: origin)
  }

  override func draw(_ dirtyRect: NSRect) {
    super.draw(dirtyRect)
    guard let window, window.firstResponder === self else { return }
    theme.text.setFill()
    for cursor in insertionCarets.dropFirst() {
      let screen = firstRect(forCharacterRange: cursor.rangeValue, actualRange: nil)
      var rect = convert(window.convertFromScreen(screen), from: nil)
      rect.size.width = 1
      if rect.intersects(dirtyRect) { rect.fill() }
    }
  }
}

/// Copy button shown at the top right of a code or quote block.
final class BlockCopyButton: NSView {
  static let reservedWidth: CGFloat = 44
  private static let buttonSize = NSSize(width: 32, height: 28)

  var contentTintColor: NSColor? {
    get { copyButton.contentTintColor }
    set { copyButton.contentTintColor = newValue }
  }

  var onCopy: () -> Void = {}

  private let copyButton = NSButton()
  private var resetCopy: DispatchWorkItem?

  init() {
    super.init(frame: .zero)
    copyButton.bezelStyle = .accessoryBarAction
    copyButton.isBordered = true
    copyButton.showsBorderOnlyWhileMouseInside = true
    copyButton.imagePosition = .imageOnly
    copyButton.imageScaling = .scaleNone
    copyButton.symbolConfiguration = .init(pointSize: 15, weight: .regular)
    copyButton.contentTintColor = .secondaryLabelColor
    copyButton.target = self
    copyButton.action = #selector(copyCode)
    copyButton.translatesAutoresizingMaskIntoConstraints = false
    setCopyImage(copied: false)
    addSubview(copyButton)
    NSLayoutConstraint.activate([
      copyButton.widthAnchor.constraint(equalToConstant: Self.buttonSize.width),
      copyButton.heightAnchor.constraint(equalToConstant: Self.buttonSize.height),
      copyButton.leadingAnchor.constraint(equalTo: leadingAnchor),
      copyButton.trailingAnchor.constraint(equalTo: trailingAnchor),
      copyButton.topAnchor.constraint(equalTo: topAnchor),
      copyButton.bottomAnchor.constraint(equalTo: bottomAnchor),
    ])
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError() }

  override func resetCursorRects() {
    addCursorRect(bounds, cursor: .arrow)
  }

  func showCopied() {
    setCopyImage(copied: true)
    resetCopy?.cancel()
    let work = DispatchWorkItem { [weak self] in self?.setCopyImage(copied: false) }
    resetCopy = work
    DispatchQueue.main.asyncAfter(deadline: .now() + 1.5, execute: work)
  }

  private func setCopyImage(copied: Bool) {
    copyButton.image = NSImage(
      systemSymbolName: copied ? "checkmark" : "doc",
      accessibilityDescription: copied ? "コピー済み" : "コピー")
    copyButton.toolTip = "コピー"
  }

  @objc private func copyCode() { onCopy() }
}
