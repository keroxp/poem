import AppKit

// These attributes describe the author's formatting independently of AppKit's display font.
extension NSAttributedString.Key {
  fileprivate static let heading = Self("Narrative.heading")
  fileprivate static let depth = Self("Narrative.depth")
  fileprivate static let number = Self("Narrative.number")
  fileprivate static let codeBlock = Self("Narrative.codeBlock")
  fileprivate static let decorations = Self("Narrative.decorations")
}

final class SourceTextView: NSTextView {
  weak var coordinator: NarrativeEditor.Coordinator?
  var lastDocument = NoteDocument()
  private(set) var externalUpdate = false
  // NSTextStorage cannot attach paragraph attributes after its final newline.
  private var finalStyle = NoteDocument.Style()

  private func attributes(_ style: NoteDocument.Style, _ run: NoteDocument.Run)
    -> [NSAttributedString.Key: Any]
  {
    let para = NSMutableParagraphStyle()
    para.lineSpacing = 6
    para.firstLineHeadIndent = CGFloat(style.depth * 19)
    para.headIndent = para.firstLineHeadIndent
    let size = style.heading > 0 ? CGFloat(max(16, 28 - 3 * style.heading)) : 15
    var font =
      style.code || run.decorations.contains(.code)
      ? NSFont.monospacedSystemFont(ofSize: size, weight: .regular)
      : NSFont.systemFont(ofSize: size, weight: style.heading > 0 ? .semibold : .regular)
    if run.decorations.contains(.bold) {
      font = NSFontManager.shared.convert(font, toHaveTrait: .boldFontMask)
    }
    if run.decorations.contains(.italic) {
      font = NSFontManager.shared.convert(font, toHaveTrait: .italicFontMask)
    }
    var result: [NSAttributedString.Key: Any] = [
      .font: font, .paragraphStyle: para, .foregroundColor: NSColor.labelColor,
      .heading: style.heading, .depth: style.depth, .codeBlock: style.code,
      .decorations: run.decorations.map(\.rawValue).sorted(),
    ]
    if let n = style.number { result[.number] = n }
    if run.decorations.contains(.strike) { result[.strikethroughStyle] = 1 }
    if let link = run.link { result[.link] = URL(string: link) ?? (link as Any) }
    return result
  }

  private func style(_ attrs: [NSAttributedString.Key: Any]) -> NoteDocument.Style {
    .init(
      heading: attrs[.heading] as? Int ?? 0, depth: attrs[.depth] as? Int ?? 0,
      number: attrs[.number] as? Int, code: attrs[.codeBlock] as? Bool ?? false)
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
    for (i, paragraph) in document.paragraphs.enumerated() {
      for span in paragraph.runs {
        result.append(
          NSAttributedString(string: span.text, attributes: attributes(paragraph.style, span)))
      }
      if i + 1 < document.paragraphs.count {
        result.append(
          NSAttributedString(string: "\n", attributes: attributes(paragraph.style, .init(text: "")))
        )
      }
    }
    finalStyle = document.paragraphs.last?.style ?? .init()
    textStorage?.setAttributedString(result)
    lastDocument = document
    let start = min(selected.location, result.length)
    setSelectedRange(NSRange(location: start, length: min(selected.length, result.length - start)))
    syncTypingStyle()
    needsDisplay = true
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

  func syncTypingStyle() {
    guard !hasMarkedText(), let storage = textStorage else { return }
    let offset = min(selectedRange().location, storage.length)
    let line = (string as NSString).lineRange(for: NSRange(location: offset, length: 0))
    let current = paragraphStyle(at: line.location)
    var span = NoteDocument.Run(text: "")
    if offset > line.location {
      span = run("", storage.attributes(at: offset - 1, effectiveRange: nil))
    }
    typingAttributes = attributes(current, span)
  }

  override func paste(_ sender: Any?) {
    if let value = NSPasteboard.general.string(forType: .string) {
      insertText(value, replacementRange: selectedRange())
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
    let previous = readDocument()
    let previousSelection = selectedRange()
    undoManager?.registerUndo(withTarget: self) {
      $0.restore(previous, selection: previousSelection)
    }
    load(document)
    let length = (string as NSString).length
    let start = min(length, selection.location)
    setSelectedRange(NSRange(location: start, length: min(selection.length, length - start)))
    coordinator?.sourceChanged(self)
  }

  private func indent(_ amount: Int) {
    change { document, selected in
      for i in selected {
        var style = document.paragraphs[i].style
        style.depth = max(0, style.depth + amount)
        if amount > 0 {
          style.heading = 0
          style.code = false
        }
        if style.depth == 0 { style.number = nil }
        document.paragraphs[i].style = style
      }
    }
  }

  override func insertTab(_ sender: Any?) { indent(1) }
  override func insertBacktab(_ sender: Any?) { indent(-1) }

  override func deleteBackward(_ sender: Any?) {
    let selection = selectedRange()
    if !hasMarkedText(), selection.length == 0,
      lines.contains(where: { $0.location == selection.location })
    {
      let current = paragraphStyle(at: selection.location)
      if current.depth > 0 {
        indent(-1)
        return
      }
      if current.heading > 0 {
        change { doc, range in doc.paragraphs[range.lowerBound].style.heading = 0 }
        return
      }
    }
    super.deleteBackward(sender)
  }

  override func insertNewline(_ sender: Any?) {
    guard !hasMarkedText() else {
      super.insertNewline(sender)
      return
    }
    let selection = selectedRange()
    guard let line = lines.last(where: { $0.location <= selection.location }) else { return }
    let current = paragraphStyle(at: line.location)
    if selection.length == 0, line.length == 0, current.depth > 0 {
      indent(-1)
      return
    }

    let startsList = current.depth == 0 && !current.code && line.length > 0
    var next = current
    next.heading = 0
    if startsList { next.depth = 1 }
    if let number = next.number, number < Int.max { next.number = number + 1 }

    super.insertNewline(sender)
    guard selectedRange().location == selection.location + 1 else { return }
    change { document, selected in
      let index = selected.lowerBound
      if startsList, index > 0 { document.paragraphs[index - 1].style.heading = 2 }
      document.paragraphs[index].style = next
    }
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
    if mods == .command, let level = Int(event.charactersIgnoringModifiers ?? ""),
      (1...3).contains(level)
    {
      change { doc, selected in
        let remove = selected.allSatisfy { doc.paragraphs[$0].style.heading == level }
        for i in selected { doc.paragraphs[i].style = .init(heading: remove ? 0 : level) }
      }
      return true
    }
    if mods == .control && [123, 124].contains(event.keyCode) {
      indent(event.keyCode == 124 ? 1 : -1)
      return true
    }
    if (mods == .control || mods == .option) && [125, 126].contains(event.keyCode) {
      moveLines(down: event.keyCode == 125, subtree: mods == .option)
      return true
    }
    return false
  }

  private func moveLines(down: Bool, subtree: Bool) {
    var document = readDocument()
    let positions = lines
    let selection = selectedRange()
    let first = positions.lastIndex { $0.location <= selection.location } ?? 0
    var last =
      positions.lastIndex { $0.location <= max(selection.location, NSMaxRange(selection) - 1) }
      ?? first
    let depth = document.paragraphs[first].style.depth
    if subtree {
      while last + 1 < positions.count && document.paragraphs[last + 1].style.depth > depth {
        last += 1
      }
    }
    var neighbor = down ? last + 1 : first - 1
    guard positions.indices.contains(neighbor) else { return }
    if subtree && down {
      let other = document.paragraphs[neighbor].style.depth
      while neighbor + 1 < positions.count && document.paragraphs[neighbor + 1].style.depth > other
      { neighbor += 1 }
    } else if subtree {
      while neighbor > 0 && document.paragraphs[neighbor].style.depth > depth { neighbor -= 1 }
    }
    let group = Array(document.paragraphs[first...last])
    document.paragraphs.removeSubrange(first...last)
    let target = down ? neighbor + 1 - group.count : neighbor
    document.paragraphs.insert(contentsOf: group, at: target)
    let start = document.paragraphs.prefix(target).reduce(0) { $0 + $1.text.utf16.count + 1 }
    restore(
      document,
      selection: NSRange(
        location: start + selection.location - positions[first].location, length: selection.length))
  }

  func applyFormat(_ format: NoteDocument.Decoration, to selection: NSRange) {
    applyInline(to: selection) { spans in
      let remove = spans.allSatisfy { $0.decorations.contains(format) }
      for i in spans.indices {
        if remove {
          spans[i].decorations.remove(format)
        } else {
          spans[i].decorations.insert(format)
        }
      }
    }
  }

  func applyLink(_ url: URL, to selection: NSRange) {
    applyInline(to: selection) { spans in
      for i in spans.indices { spans[i].link = url.absoluteString }
    }
  }

  private func applyInline(to selection: NSRange, transform: (inout [NoteDocument.Run]) -> Void) {
    guard selection.length > 0 else { return }
    let ranges = lines
    guard let index = ranges.firstIndex(where: { NSIntersectionRange($0, selection) == selection })
    else { return }
    var doc = readDocument()
    var offset = ranges[index].location
    var before = [NoteDocument.Run]()
    var inside = [NoteDocument.Run]()
    var after = [NoteDocument.Run]()
    for span in doc.paragraphs[index].runs {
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
    doc.paragraphs[index].runs = before + inside + after
    restore(doc, selection: selection)
  }

  override func draw(_ dirtyRect: NSRect) {
    super.draw(dirtyRect)
    guard let layoutManager else { return }
    for line in lines {
      let style = paragraphStyle(at: line.location)
      guard style.depth > 0 else { continue }
      let rect: NSRect
      if line.location == (string as NSString).length {
        rect = layoutManager.extraLineFragmentRect
      } else {
        let glyph = layoutManager.glyphIndexForCharacter(at: line.location)
        rect = layoutManager.lineFragmentRect(forGlyphAt: glyph, effectiveRange: nil)
      }
      let x = textContainerOrigin.x + CGFloat(style.depth * 19) - 18
      let y = textContainerOrigin.y + rect.minY
      let marker = style.number.map { "\($0)." } ?? "•"
      (marker as NSString).draw(
        at: NSPoint(x: x, y: y),
        withAttributes: [
          .font: NSFont.systemFont(ofSize: 14), .foregroundColor: NSColor.secondaryLabelColor,
        ])
    }
  }
}
