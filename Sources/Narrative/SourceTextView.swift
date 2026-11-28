import AppKit

// These attributes describe the author's formatting independently of AppKit's display font.
extension NSAttributedString.Key {
  fileprivate static let heading = Self("Narrative.heading")
  fileprivate static let depth = Self("Narrative.depth")
  fileprivate static let number = Self("Narrative.number")
  fileprivate static let codeBlock = Self("Narrative.codeBlock")
  fileprivate static let codeBlockID = Self("Narrative.codeBlockID")
  fileprivate static let quote = Self("Narrative.quote")
  fileprivate static let codeHeader = Self("Narrative.codeHeader")
  fileprivate static let decorations = Self("Narrative.decorations")
}

final class SourceTextView: NSTextView {
  // Code and quote blocks extend left into the gutter where a list bullet would sit.
  static let blockInset: CGFloat = 12
  // Space outside code and quote blocks, and between their edge and the text.
  static let blockMargin: CGFloat = 8
  static let blockPadding: CGFloat = 8
  // The scroll view spans the whole pane; the text wraps within a centered column.
  static let columnMargin: CGFloat = 32

  var metrics = EditorMetrics() {
    didSet {
      guard metrics != oldValue else { return }
      load(readDocument())
      updateInset()
    }
  }

  override func setFrameSize(_ newSize: NSSize) {
    super.setFrameSize(newSize)
    updateInset()
    scheduleControlsUpdate()
  }

  private func updateInset() {
    let width = frame.width
    let column = min(
      CGFloat(metrics.wrapWidth) + Self.blockInset * 2, max(0, width - Self.columnMargin * 2))
    let inset = ((width - column) / 2 + Self.blockInset).rounded()
    if textContainerInset.width != inset {
      textContainerInset = NSSize(width: inset, height: textContainerInset.height)
    }
  }
  weak var coordinator: NarrativeEditor.Coordinator?
  var lastDocument = NoteDocument()
  private(set) var externalUpdate = false
  // NSTextStorage cannot attach paragraph attributes after its final newline.
  private var finalStyle = NoteDocument.Style()
  private var insertionCarets: [NSValue] = []

  private func attributes(_ style: NoteDocument.Style, _ run: NoteDocument.Run)
    -> [NSAttributedString.Key: Any]
  {
    let para = NSMutableParagraphStyle()
    para.firstLineHeadIndent = CGFloat(style.depth * 19)
    if style.code { para.tailIndent = -Self.blockInset }
    if style.code && style.codeHeader {
      para.tailIndent = -(Self.blockInset + BlockCopyButton.reservedWidth)
    }
    // Quotes keep the right edge clear for their copy button.
    if style.quote { para.tailIndent = -BlockCopyButton.reservedWidth }
    para.headIndent = para.firstLineHeadIndent
    let size = CGFloat(style.heading ? metrics.headingFontSize : metrics.fontSize)
    var font =
      style.code && style.codeHeader
      ? headerFont
      : style.code || run.decorations.contains(.code)
        ? NSFont.monospacedSystemFont(ofSize: size, weight: .regular)
        : NSFont.systemFont(ofSize: size, weight: style.heading ? .semibold : .regular)
    if run.decorations.contains(.bold) {
      font = NSFontManager.shared.convert(font, toHaveTrait: .boldFontMask)
    }
    if run.decorations.contains(.italic) {
      font = NSFontManager.shared.convert(font, toHaveTrait: .italicFontMask)
    }
    // A fixed line box like CSS line-height, with the glyphs centered in it.
    let glyphHeight = font.ascender - font.descender
    let lineHeight = max(
      CGFloat(style.heading ? metrics.headingLineHeight : metrics.lineHeight), ceil(glyphHeight))
    para.minimumLineHeight = lineHeight
    para.maximumLineHeight = lineHeight
    var result: [NSAttributedString.Key: Any] = [
      .font: font, .paragraphStyle: para, .baselineOffset: (lineHeight - glyphHeight) / 2,
      .foregroundColor: style.quote || (style.code && style.codeHeader)
        ? NSColor.secondaryLabelColor : NSColor.labelColor,
      .heading: style.heading, .depth: style.depth, .codeBlock: style.code,
      .quote: style.quote,
      .decorations: run.decorations.map(\.rawValue).sorted(),
    ]
    if let n = style.number { result[.number] = n }
    if let id = style.codeBlockID { result[.codeBlockID] = id.uuidString }
    if style.code && style.codeHeader { result[.codeHeader] = true }
    if run.decorations.contains(.strike) { result[.strikethroughStyle] = 1 }
    if let link = run.link { result[.link] = URL(string: link) ?? (link as Any) }
    return result
  }

  private func style(_ attrs: [NSAttributedString.Key: Any]) -> NoteDocument.Style {
    .init(
      heading: attrs[.heading] as? Bool ?? false, depth: attrs[.depth] as? Int ?? 0,
      number: attrs[.number] as? Int, code: attrs[.codeBlock] as? Bool ?? false,
      codeBlockID: (attrs[.codeBlockID] as? String).flatMap(UUID.init(uuidString:)),
      quote: attrs[.quote] as? Bool ?? false,
      codeHeader: attrs[.codeHeader] as? Bool ?? false)
  }

  private var headerFont: NSFont {
    .monospacedSystemFont(ofSize: max(9, CGFloat(metrics.fontSize) - 2), weight: .medium)
  }

  private func run(_ text: String, _ attrs: [NSAttributedString.Key: Any]) -> NoteDocument.Run {
    let flags = (attrs[.decorations] as? [String] ?? []).compactMap(
      NoteDocument.Decoration.init(rawValue:))
    let link = (attrs[.link] as? URL)?.absoluteString ?? attrs[.link] as? String
    return .init(text: text, decorations: Set(flags), link: link)
  }

  func load(_ document: NoteDocument) {
    externalUpdate = true
    defer { externalUpdate = false }
    let selected = selectedRange()
    let result = NSMutableAttributedString()
    let rows = document.paragraphs
    for (i, paragraph) in rows.enumerated() {
      for span in paragraph.runs {
        result.append(
          NSAttributedString(string: span.text, attributes: attributes(paragraph.style, span)))
      }
      if i + 1 < rows.count {
        result.append(
          NSAttributedString(string: "\n", attributes: attributes(paragraph.style, .init(text: "")))
        )
      }
    }
    finalStyle = rows.last?.style ?? .init()
    textStorage?.setAttributedString(result)
    lastDocument = document
    let start = min(selected.location, result.length)
    setSelectedRange(NSRange(location: start, length: min(selected.length, result.length - start)))
    refreshBlockSpacing()
    syncTypingStyle()
    needsDisplay = true
  }

  private static func sameBlock(_ a: NoteDocument.Style, _ b: NoteDocument.Style) -> Bool {
    NoteDocument.sameCodeBlock(a, b)
      || (a.quote && b.quote && a.depth == b.depth && !a.code && !b.code)
  }

  /// Gives the first and last lines of each code or quote block room for its margin and padding.
  func refreshBlockSpacing() {
    guard let storage = textStorage, storage.length > 0 else { return }
    let source = storage.string as NSString
    let positions = lines
    let styles = positions.map { paragraphStyle(at: $0.location) }
    storage.beginEditing()
    for i in positions.indices where positions[i].location < storage.length {
      let (before, after) = Self.blockSpacing(at: i, in: styles)
      let range = source.paragraphRange(for: NSRange(location: positions[i].location, length: 0))
      storage.enumerateAttribute(.paragraphStyle, in: range) { value, part, _ in
        guard let para = value as? NSParagraphStyle,
          para.paragraphSpacingBefore != before || para.paragraphSpacing != after
        else { return }
        let updated = para.mutableCopy() as! NSMutableParagraphStyle
        updated.paragraphSpacingBefore = before
        updated.paragraphSpacing = after
        storage.addAttribute(.paragraphStyle, value: updated, range: part)
      }
    }
    storage.endEditing()
    scheduleControlsUpdate()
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

  private func updateBlockControls() {
    let positions = lines
    var seen = Set<String>()
    func place(_ key: String, _ rect: NSRect, copy: @escaping () -> String) {
      seen.insert(key)
      let button: BlockCopyButton
      if let existing = blockControls[key] {
        button = existing
      } else {
        button = BlockCopyButton()
        addSubview(button)
        blockControls[key] = button
      }
      button.onCopy = { [weak self, weak button] in
        guard self != nil else { return }
        NSPasteboard.general.clearContents()
        if NSPasteboard.general.setString(copy(), forType: .string) { button?.showCopied() }
      }
      let size = button.fittingSize
      let lineHeight = CGFloat(metrics.lineHeight)
      button.frame =
        NSRect(
          x: rect.maxX - size.width - 6,
          y: rect.minY + Self.blockPadding + (lineHeight - size.height) / 2,
          width: size.width, height: size.height
        ).integral
    }
    for block in codeBlocks() {
      guard let id = paragraphStyle(at: positions[block.first].location).codeBlockID else {
        continue
      }
      place("code:\(id)", block.rect) { [weak self] in
        (self?.readDocument().paragraphs ?? [])
          .filter { $0.style.code && $0.style.codeBlockID == id && !$0.style.codeHeader }
          .map(\.text).joined(separator: "\n")
      }
    }
    for (number, block) in quoteBlocks().enumerated() {
      let first = block.first
      place("quote:\(number)", block.rect) { [weak self] in
        guard let self else { return "" }
        let rows = readDocument().paragraphs
        guard first < rows.count else { return "" }
        let depth = rows[first].style.depth
        var body: [String] = []
        var i = first
        while i < rows.count, rows[i].style.quote, !rows[i].style.code,
          rows[i].style.depth == depth
        {
          body.append(rows[i].text)
          i += 1
        }
        return body.joined(separator: "\n")
      }
    }
    for (key, button) in Array(blockControls) where !seen.contains(key) {
      button.removeFromSuperview()
      blockControls[key] = nil
    }
  }

  private var lines: [NSRange] {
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
    document.paragraphs = lines.map { range in
      var paragraph = NoteDocument.Paragraph(style: paragraphStyle(at: range.location))
      storage.enumerateAttributes(in: range) { attrs, range, _ in
        let span = self.run(source.substring(with: range), attrs)
        if let last = paragraph.runs.last, last.decorations == span.decorations,
          last.link == span.link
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

  /// Spacing above and below line `i`: the margin and padding of the block it opens or closes.
  private static func blockSpacing(at i: Int, in styles: [NoteDocument.Style]) -> (
    before: CGFloat, after: CGFloat
  ) {
    let style = styles[i]
    guard style.code || style.quote else { return (0, 0) }
    let outer = blockMargin + blockPadding
    let opens = i == 0 || !sameBlock(styles[i - 1], style)
    let closes = i + 1 == styles.count || !sameBlock(style, styles[i + 1])
    return (opens ? outer : 0, closes ? outer : 0)
  }

  func syncTypingStyle() {
    guard !hasMarkedText(), let storage = textStorage else { return }
    let offset = min(selectedRange().location, storage.length)
    let line = (string as NSString).lineRange(for: NSRange(location: offset, length: 0))
    let current = paragraphStyle(at: line.location)
    var span = NoteDocument.Run(text: "")
    if offset > line.location {
      span = run("", storage.attributes(at: offset - 1, effectiveRange: nil))
    }
    var typing = attributes(current, span)
    // IME marked text takes these attributes; keep the block's spacing so the line keeps its height.
    let positions = lines
    if let index = positions.lastIndex(where: { $0.location <= line.location }),
      let para = (typing[.paragraphStyle] as? NSParagraphStyle)?.mutableCopy()
        as? NSMutableParagraphStyle
    {
      let spacing = Self.blockSpacing(
        at: index, in: positions.map { paragraphStyle(at: $0.location) })
      para.paragraphSpacingBefore = spacing.before
      para.paragraphSpacing = spacing.after
      typing[.paragraphStyle] = para
    }
    typingAttributes = typing
  }

  override func paste(_ sender: Any?) {
    guard let value = NSPasteboard.general.string(forType: .string) else { return }
    if replaceAcrossSelections(with: value) || pasteConverted(value) { return }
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
  func insertAtStart(_ text: String) {
    setSelectedRange(NSRange(location: 0, length: 0))
    if pasteConverted(text) { return }
    let separator = (string as NSString).length > 0 ? "\n" : ""
    insertText(text + separator, replacementRange: NSRange(location: 0, length: 0))
    setSelectedRange(NSRange(location: (text as NSString).length, length: 0))
  }

  /// Pastes Markdown or Scrapbox text as formatted paragraphs. Returns false to paste as is.
  private func pasteConverted(_ value: String) -> Bool {
    guard !hasMarkedText(), selectedRanges.count == 1, insertionCarets.isEmpty,
      let format = PasteImport.detect(value)
    else { return false }
    let positions = lines
    let selection = selectedRange()
    guard let first = positions.lastIndex(where: { $0.location <= selection.location }),
      let last = positions.lastIndex(where: { $0.location <= NSMaxRange(selection) })
    else { return false }
    var document = readDocument()
    var rows = document.paragraphs
    let style = rows[first].style
    // Inside a code block, text is code: paste it unchanged.
    guard !style.code, !rows[last].style.code else { return false }
    var parsed = PasteImport.paragraphs(from: value, as: format)
    guard !parsed.isEmpty else { return false }
    // Pasted into a list item, top-level items become its siblings.
    if style.depth > 0 {
      parsed = parsed.map { row in
        var row = row
        row.style.depth = row.style.depth == 0 ? style.depth : row.style.depth + style.depth - 1
        row.style.heading = false
        return row
      }
    }
    let start = selection.location - positions[first].location
    let end = NSMaxRange(selection) - positions[last].location
    let prefix = PasteImport.slice(rows[first].runs, 0..<start)
    let suffix = PasteImport.slice(rows[last].runs, end..<rows[last].text.utf16.count)
    var replacement: [NoteDocument.Paragraph] = []
    let caretRow: Int
    let caretColumn: Int
    if parsed.count == 1, parsed[0].style == NoteDocument.Style() {
      // Inline markup only: keep the line and its style.
      let inserted = PasteImport.merge(prefix + parsed[0].runs)
      replacement = [
        NoteDocument.Paragraph(style: style, runs: PasteImport.merge(inserted + suffix))
      ]
      caretRow = 0
      caretColumn = inserted.reduce(0) { $0 + $1.text.utf16.count }
    } else {
      if !prefix.isEmpty { replacement.append(NoteDocument.Paragraph(style: style, runs: prefix)) }
      replacement += parsed
      caretRow = replacement.count - 1
      caretColumn = replacement[caretRow].text.utf16.count
      if !suffix.isEmpty {
        replacement.append(NoteDocument.Paragraph(style: rows[last].style, runs: suffix))
      }
    }
    rows.replaceSubrange(first...last, with: replacement)
    document.paragraphs = rows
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
    super.insertText(insertString, replacementRange: replacementRange)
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

  override func unmarkText() {
    super.unmarkText()
    coordinator?.sourceChanged(self)
  }

  private func change(_ transform: (inout NoteDocument, ClosedRange<Int>) -> Void) {
    guard !hasMarkedText() else { return }
    let selection = selectedRange()
    let ranges = lines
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
    syncTypingStyle()
    coordinator?.sourceChanged(self)
  }

  private func indent(_ amount: Int) {
    guard !hasMarkedText(), selectedRanges.count == 1 else { return }
    let selection = selectedRange()
    let positions = lines
    guard let first = positions.lastIndex(where: { $0.location <= selection.location }) else {
      return
    }
    let lastCharacter = max(selection.location, NSMaxRange(selection) - 1)
    let last = positions.lastIndex { $0.location <= lastCharacter } ?? first
    var document = readDocument()
    var rows = document.paragraphs
    let end = document.subtreeEnd(at: last)
    let depth = rows[first].style.depth
    guard rows[first..<end].allSatisfy({ $0.style.depth >= depth }) else { return }
    if amount < 0 && depth == 0 { return }
    if amount > 0 {
      let maxDepth = first == 0 ? 1 : rows[first - 1].style.depth + 1
      guard depth < maxDepth, !rows[first..<end].contains(where: { $0.style.heading }) else {
        return
      }
    }

    var target = first
    if amount < 0, let parent = rows[..<first].lastIndex(where: { $0.style.depth < depth }) {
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
    document.paragraphs = rows
    let start = rows.prefix(target).reduce(0) { $0 + $1.text.utf16.count + 1 }
    restore(
      document,
      selection: NSRange(
        location: start + selection.location - positions[first].location, length: selection.length))
  }

  override func insertTab(_ sender: Any?) {
    if !hasMarkedText(), selectedRanges.count == 1,
      let line = lines.last(where: { $0.location <= selectedRange().location }),
      paragraphStyle(at: line.location).code
    {
      insertText("\t", replacementRange: selectedRange())
    } else {
      indent(1)
    }
  }
  override func insertBacktab(_ sender: Any?) { indent(-1) }

  override func deleteBackward(_ sender: Any?) {
    if replaceAcrossSelections(with: "", deleting: #selector(deleteBackward(_:))) { return }
    let selection = selectedRange()
    if !hasMarkedText(), selectedRanges.count == 1, selection.length == 0 {
      let positions = lines
      guard let index = positions.firstIndex(where: { $0.location == selection.location }) else {
        super.deleteBackward(sender)
        return
      }
      if positions[index].length == 0, positions.count > 1 {
        deleteEmptyLine(at: index, positions: positions)
        return
      }
      let current = paragraphStyle(at: selection.location)
      if current.depth > 0 && !current.code {
        indent(-1)
        return
      }
      if current.heading {
        change { doc, range in doc.paragraphs[range.lowerBound].style.heading = false }
        return
      }
    }
    super.deleteBackward(sender)
  }

  private func deleteEmptyLine(at index: Int, positions: [NSRange]) {
    var document = readDocument()
    var rows = document.paragraphs
    let end = document.subtreeEnd(at: index)
    let joinsSection =
      rows[index].style.depth == 0
      && rows[..<index].last(where: { $0.style.depth == 0 })?.style.heading == true
    if !joinsSection {
      for child in (index + 1)..<end {
        rows[child].style.depth -= 1
        if rows[child].style.depth == 0 { rows[child].style.number = nil }
      }
    }
    rows.remove(at: index)
    document.paragraphs = rows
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
    let positions = lines
    guard let index = positions.lastIndex(where: { $0.location <= selection.location }) else {
      return
    }
    let line = positions[index]
    let current = paragraphStyle(at: line.location)
    let startsBlock =
      current.depth == 0 && !current.code && !current.quote && line.length > 0
    if startsBlock && NSMaxRange(selection) <= NSMaxRange(line) {
      startChild(splitAtCursor: true)
      return
    }
    if current.code && current.codeHeader {
      // The language line is a single line: Enter moves into the code below it.
      if index + 1 < positions.count,
        NoteDocument.sameCodeBlock(current, paragraphStyle(at: positions[index + 1].location))
      {
        setSelectedRange(NSRange(location: positions[index + 1].location, length: 0))
        syncTypingStyle()
        return
      }
    }
    var next = current
    next.heading = false
    next.codeHeader = false
    if let number = next.number, number < Int.max { next.number = number + 1 }
    super.insertNewline(sender)
    guard selectedRange().location == selection.location + 1 else { return }
    change { document, selected in
      document.paragraphs[selected.lowerBound].style = next
    }
    syncTypingStyle()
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
    let positions = lines
    guard let index = positions.lastIndex(where: { $0.location <= selection.location }) else {
      return
    }
    var doc = readDocument()
    var rows = doc.paragraphs
    var row = rows[index]
    guard row.style.depth == 0, !row.style.code, !row.text.isEmpty else { return }
    let split =
      splitAtCursor ? selection.location - positions[index].location : row.text.utf16.count
    if !row.style.heading, split == row.text.utf16.count, index + 1 < rows.count,
      rows[index + 1].style.depth > 0
    {
      rows[index].style.heading = true
      doc.paragraphs = rows
      restore(doc, selection: NSRange(location: positions[index + 1].location, length: 0))
      return
    }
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
    row.style.heading = true
    row.style.code = false
    row.style.number = nil
    rows[index] = row
    let child = NoteDocument.Paragraph(style: .init(depth: row.style.depth + 1), runs: right)
    rows.insert(child, at: index + 1)
    doc.paragraphs = rows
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
    let positions = lines
    let selection = selectedRange()
    guard let index = positions.lastIndex(where: { $0.location <= selection.location }) else {
      return
    }
    var document = readDocument()
    var rows = document.paragraphs
    let current = rows[index]
    let start: Int
    if current.style.code {
      var end = index + 1
      while end < rows.count && NoteDocument.sameCodeBlock(current.style, rows[end].style) {
        end += 1
      }
      let following = NoteDocument.Paragraph(style: .init(depth: current.style.depth))
      if end < rows.count, rows[end].text.isEmpty, rows[end].style == following.style {
        start = end
      } else {
        rows.insert(following, at: end)
        start = end
      }
    } else {
      let end = document.subtreeEnd(at: index)
      let depth = current.style.depth + (current.style.heading ? 1 : 0)
      let id = UUID()
      let block = [
        NoteDocument.Paragraph(
          style: .init(depth: depth, code: true, codeBlockID: id, codeHeader: true)),
        NoteDocument.Paragraph(style: .init(depth: depth, code: true, codeBlockID: id)),
      ]
      let at: Int
      if current.text.isEmpty && !current.style.heading && end == index + 1 {
        rows.remove(at: index)
        at = index
      } else if current.style.heading {
        at = index + 1
      } else {
        at = end
      }
      rows.insert(contentsOf: block, at: at)
      start = at + 1
    }
    document.paragraphs = rows
    let offset = rows.prefix(start).reduce(0) { $0 + $1.text.utf16.count + 1 }
    restore(document, selection: NSRange(location: offset, length: 0))
    scrollRangeToVisible(selectedRange())
  }

  func toggleQuote() {
    let positions = lines
    let selection = selectedRange()
    if selection.length == 0, selectedRanges.count == 1, insertionCarets.isEmpty,
      let index = positions.lastIndex(where: { $0.location <= selection.location }),
      paragraphStyle(at: positions[index].location).quote
    {
      exitQuote(at: index)
      return
    }
    change { document, selected in
      let rows = selected.filter {
        !document.paragraphs[$0].style.code && !document.paragraphs[$0].style.heading
      }
      let quoted = !rows.isEmpty && rows.allSatisfy { document.paragraphs[$0].style.quote }
      for row in rows { document.paragraphs[row].style.quote = !quoted }
    }
    syncTypingStyle()
  }

  // Like leaving a code block: continue on a plain line after the whole quote.
  private func exitQuote(at index: Int) {
    var document = readDocument()
    var rows = document.paragraphs
    let current = rows[index].style
    var end = index + 1
    while end < rows.count && rows[end].style.quote && rows[end].style.depth == current.depth {
      end += 1
    }
    let following = NoteDocument.Paragraph(style: .init(depth: current.depth))
    if !(end < rows.count && rows[end].text.isEmpty && rows[end].style == following.style) {
      rows.insert(following, at: end)
    }
    document.paragraphs = rows
    let offset = rows.prefix(end).reduce(0) { $0 + $1.text.utf16.count + 1 }
    restore(document, selection: NSRange(location: offset, length: 0))
    syncTypingStyle()
    scrollRangeToVisible(selectedRange())
  }

  private func handleCommandReturn(_ event: NSEvent) -> Bool {
    guard [36, 76].contains(event.keyCode) else { return false }
    guard selectedRanges.count == 1, insertionCarets.isEmpty else { return true }
    let positions = lines
    guard let index = positions.lastIndex(where: { $0.location <= selectedRange().location })
    else { return true }
    let style = paragraphStyle(at: positions[index].location)
    if style.code {
      toggleCodeBlock()
    } else if style.quote {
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
    var rows = document.paragraphs
    guard let parent = rows[..<index].last(where: { $0.style.depth == 0 }),
      parent.style.heading
    else { return }

    let end = document.subtreeEnd(at: index)
    let titleIndex: Int
    if rows[index].text.isEmpty {
      // The old children become direct children of the new heading.
      for child in (index + 1)..<end { rows[child].style.depth -= 1 }
      rows[index] = .init()
      titleIndex = index
    } else {
      rows.insert(.init(), at: end)
      titleIndex = end
    }
    document.paragraphs = rows
    let offset = rows.prefix(titleIndex).reduce(0) { $0 + $1.text.utf16.count + 1 }
    restore(document, selection: NSRange(location: offset, length: 0))
    scrollRangeToVisible(selectedRange())
  }

  private func selectOutlineLine() {
    let selection = selectedRange()
    let positions = lines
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
    let positions = lines
    let selection = selectedRange()
    let first = positions.lastIndex { $0.location <= selection.location } ?? 0
    let lastCharacter = max(selection.location, NSMaxRange(selection) - 1)
    let last = positions.lastIndex { $0.location <= lastCharacter } ?? first
    var document = readDocument()
    var rows = document.paragraphs
    let end = document.subtreeEnd(at: last)
    let target = down ? end : first
    let block = Array(rows[first..<end])
    let start = rows.prefix(target).reduce(0) { $0 + $1.text.utf16.count + 1 }
    rows.insert(contentsOf: block, at: target)
    document.paragraphs = rows
    restore(
      document,
      selection: NSRange(
        location: start + selection.location - positions[first].location, length: selection.length))
    scrollRangeToVisible(selectedRange())
  }

  private func moveLines(down: Bool) {
    guard selectedRanges.count == 1 else { return }
    var document = readDocument()
    let positions = lines
    let selection = selectedRange()
    let first = positions.lastIndex { $0.location <= selection.location } ?? 0
    var last =
      positions.lastIndex { $0.location <= max(selection.location, NSMaxRange(selection) - 1) }
      ?? first
    var rows = document.paragraphs
    let depth = rows[first].style.depth
    last = document.subtreeEnd(at: last) - 1
    guard rows[first...last].allSatisfy({ $0.style.depth >= depth }) else { return }
    var neighbor = down ? last + 1 : first - 1
    guard positions.indices.contains(neighbor) else { return }
    if down {
      guard rows[neighbor].style.depth == depth else { return }
      neighbor = document.subtreeEnd(at: neighbor) - 1
    } else {
      while neighbor > 0 && rows[neighbor].style.depth > depth { neighbor -= 1 }
      guard rows[neighbor].style.depth == depth else { return }
    }
    let group = Array(rows[first...last])
    rows.removeSubrange(first...last)
    let target = down ? neighbor + 1 - group.count : neighbor
    rows.insert(contentsOf: group, at: target)
    let start = rows.prefix(target).reduce(0) { $0 + $1.text.utf16.count + 1 }
    document.paragraphs = rows
    restore(
      document,
      selection: NSRange(
        location: start + selection.location - positions[first].location, length: selection.length))
  }

  func applyLink(_ url: URL, to selection: NSRange) {
    applyInline(to: selection) { spans in
      for i in spans.indices { spans[i].link = url.absoluteString }
    }
  }

  func perform(_ action: EditorCommand.Action) {
    switch action {
    case .codeBlock: toggleCodeBlock()
    case .quote: toggleQuote()
    case .link: addSelectionLink()
    case .decoration(let decoration): applyKeyboardDecoration(decoration)
    }
  }

  private func addSelectionLink() {
    guard let window, selectedRange().length > 0 else { return }
    let selection = selectedRange()
    let input = NSTextField(frame: NSRect(x: 0, y: 0, width: 270, height: 24))
    input.placeholderString = "https://example.com"
    let alert = NSAlert()
    alert.messageText = "リンクを追加"
    alert.accessoryView = input
    alert.addButton(withTitle: "追加")
    alert.addButton(withTitle: "キャンセル")
    alert.window.initialFirstResponder = input
    alert.beginSheetModal(for: window) { [weak self] result in
      guard let self, result == .alertFirstButtonReturn,
        let url = URL(string: input.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)),
        let scheme = url.scheme?.lowercased(), ["http", "https"].contains(scheme),
        url.host != nil
      else { return }
      applyLink(url, to: selection)
    }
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
    let positions = lines
    var document = readDocument()
    var rows = document.paragraphs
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
    document.paragraphs = rows
    restore(document, selections: selections)
  }

  private func applyInline(to selection: NSRange, transform: (inout [NoteDocument.Run]) -> Void) {
    guard selection.length > 0 else { return }
    let ranges = lines
    guard let index = ranges.firstIndex(where: { NSIntersectionRange($0, selection) == selection })
    else { return }
    var doc = readDocument()
    let local = NSRange(
      location: selection.location - ranges[index].location, length: selection.length)
    doc.paragraphs[index].runs = replacingRuns(
      doc.paragraphs[index].runs, in: local, transform: transform)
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

  func codeBlockRects() -> [NSRect] { codeBlocks().map(\.rect) }

  private func codeBlocks() -> [(rect: NSRect, first: Int)] {
    blockRects(matching: \.code, same: { NoteDocument.sameCodeBlock($0, $1) })
  }

  private func quoteRects() -> [NSRect] { quoteBlocks().map(\.rect) }

  private func quoteBlocks() -> [(rect: NSRect, first: Int)] {
    blockRects(
      matching: { $0.quote && !$0.code },
      same: { $0.quote && $1.quote && !$1.code && $0.depth == $1.depth })
  }

  private func blockRects(
    matching isBlock: (NoteDocument.Style) -> Bool,
    same: (NoteDocument.Style, NoteDocument.Style) -> Bool
  ) -> [(rect: NSRect, first: Int)] {
    guard let layoutManager, let textContainer else { return [] }
    let positions = lines
    let origin = textContainerOrigin
    let length = (string as NSString).length
    var rects: [(rect: NSRect, first: Int)] = []
    var i = 0
    while i < positions.count {
      let style = paragraphStyle(at: positions[i].location)
      guard isBlock(style) else {
        i += 1
        continue
      }
      let first = i
      i += 1
      while i < positions.count
        && same(style, paragraphStyle(at: positions[i].location))
      {
        i += 1
      }
      let start = positions[first].location
      let end = i < positions.count ? positions[i].location : length
      var fragment = NSRect.null
      if end > start {
        let glyphs = layoutManager.glyphRange(
          forCharacterRange: NSRange(location: start, length: end - start),
          actualCharacterRange: nil)
        layoutManager.enumerateLineFragments(forGlyphRange: glyphs) { rect, _, _, _, _ in
          fragment = fragment.union(rect)
        }
      }
      let endsOnExtraLine = i == positions.count && positions[i - 1].location == length
      if endsOnExtraLine {
        layoutManager.ensureLayout(for: textContainer)
        let extra = layoutManager.extraLineFragmentRect
        let fallback = NSRect(
          x: 0, y: fragment.isNull ? 0 : fragment.maxY, width: 0,
          height: CGFloat(metrics.lineHeight))
        fragment = fragment.union(extra.height > 0 ? extra : fallback)
      }
      if !fragment.isNull {
        // The fragments include the block's margin; draw only the padded area.
        let top = fragment.minY + Self.blockMargin
        let bottom = fragment.maxY - (endsOnExtraLine ? -Self.blockPadding : Self.blockMargin)
        let left = origin.x + CGFloat(style.depth * 19) - Self.blockInset
        let rect = NSRect(
          x: left, y: origin.y + top,
          width: max(0, bounds.width - origin.x - left), height: max(0, bottom - top))
        rects.append((rect, first))
      }
    }
    return rects
  }

  override func draw(_ dirtyRect: NSRect) {
    NSColor.quaternaryLabelColor.withAlphaComponent(0.09).setFill()
    for rect in codeBlockRects() where rect.intersects(dirtyRect) {
      NSBezierPath(roundedRect: rect, xRadius: 6, yRadius: 6).fill()
    }
    super.draw(dirtyRect)
    drawPlaceholders()
    NSColor.tertiaryLabelColor.setFill()
    for rect in quoteRects() {
      let bar = NSRect(
        x: rect.minX + 1, y: rect.minY, width: 3, height: rect.height)
      if bar.intersects(dirtyRect) {
        NSBezierPath(roundedRect: bar, xRadius: 1.5, yRadius: 1.5).fill()
      }
    }
    guard let layoutManager else { return }
    if let window, window.firstResponder === self {
      NSColor.selectedTextBackgroundColor.setFill()
      for cursor in insertionCarets.dropFirst() {
        let screen = firstRect(forCharacterRange: cursor.rangeValue, actualRange: nil)
        var rect = convert(window.convertFromScreen(screen), from: nil)
        rect.size.width = 1
        if rect.intersects(dirtyRect) { rect.fill() }
      }
    }
    for line in lines {
      let style = paragraphStyle(at: line.location)
      guard style.depth > 0 && !style.heading && !style.code && !style.quote else { continue }
      let rect: NSRect
      if line.location == (string as NSString).length {
        rect = layoutManager.extraLineFragmentRect
      } else {
        let glyph = layoutManager.glyphIndexForCharacter(at: line.location)
        rect = layoutManager.lineFragmentRect(forGlyphAt: glyph, effectiveRange: nil)
      }
      let font = NSFont.systemFont(ofSize: CGFloat(metrics.fontSize) - 1)
      let lineHeight = max(CGFloat(metrics.lineHeight), ceil(font.ascender - font.descender))
      let x = textContainerOrigin.x + CGFloat(style.depth * 19) - 18
      let y =
        textContainerOrigin.y + rect.minY
        + (min(rect.height, lineHeight) - font.ascender + font.descender) / 2
      let marker = style.number.map { "\($0)." } ?? "•"
      (marker as NSString).draw(
        at: NSPoint(x: x, y: y),
        withAttributes: [.font: font, .foregroundColor: NSColor.secondaryLabelColor])
    }
  }

  private func drawPlaceholders() {
    guard let layoutManager else { return }
    let length = (string as NSString).length
    let positions = lines
    for (i, line) in positions.enumerated() where line.length == 0 {
      let style = paragraphStyle(at: line.location)
      let label: String
      let font: NSFont
      if style.code && style.codeHeader {
        (label, font) = ("言語", headerFont)
      } else {
        continue
      }
      let rect =
        line.location == length
        ? layoutManager.extraLineFragmentRect
        : layoutManager.lineFragmentRect(
          forGlyphAt: layoutManager.glyphIndexForCharacter(at: line.location),
          effectiveRange: nil)
      // The first line of a block starts below the block's spacing.
      let opens =
        i == 0 || !Self.sameBlock(paragraphStyle(at: positions[i - 1].location), style)
      let top =
        line.location == length || !opens
        ? rect.minY : rect.minY + Self.blockMargin + Self.blockPadding
      let lineHeight = CGFloat(metrics.lineHeight)
      let y = textContainerOrigin.y + top + (lineHeight - font.ascender + font.descender) / 2
      (label as NSString).draw(
        at: NSPoint(x: textContainerOrigin.x + CGFloat(style.depth * 19), y: y),
        withAttributes: [.font: font, .foregroundColor: NSColor.placeholderTextColor])
    }
  }
}

/// Copy button shown at the top right of a code or quote block.
final class BlockCopyButton: NSView {
  static let reservedWidth: CGFloat = 44
  private static let buttonSize = NSSize(width: 32, height: 28)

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
      systemSymbolName: copied ? "checkmark" : "doc.on.doc",
      accessibilityDescription: copied ? "コピー済み" : "コピー")
    copyButton.toolTip = "コピー"
  }

  @objc private func copyCode() { onCopy() }
}
