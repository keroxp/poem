import AppKit

// These attributes describe the author's formatting independently of AppKit's display font.
extension NSAttributedString.Key {
  static let heading = Self("Narrative.heading")
  static let depth = Self("Narrative.depth")
  static let number = Self("Narrative.number")
  static let codeBlock = Self("Narrative.codeBlock")
  static let codeBlockID = Self("Narrative.codeBlockID")
  static let quote = Self("Narrative.quote")
  static let codeHeader = Self("Narrative.codeHeader")
  static let decorations = Self("Narrative.decorations")
  /// Marks the note's title, shown as the first line of the text view.
  static let linkMode = Self("Narrative.linkMode")
  static let titleLine = Self("Narrative.titleLine")
}

/// Geometry shared by the text view, its layout manager and the paragraph spacing.
enum BlockMetrics {
  /// Code and quote blocks sit inside the text column; their text starts this far in.
  static let inset: CGFloat = 12
  /// Space outside a code or quote block.
  static let margin: CGFloat = 8
  /// Space between a block's edge and its text.
  static let padding: CGFloat = 8
  static let indent: CGFloat = 19
  /// Bullets hang this far left of their text, at the parent level's text edge.
  static let bulletOffset: CGFloat = 18
  /// Numbers end this far left of the text, so their periods line up.
  static let numberGap: CGFloat = 4
  static let quoteBarWidth: CGFloat = 3
}

extension NoteDocument.Style {
  init(attributes attrs: [NSAttributedString.Key: Any]) {
    self.init(
      heading: attrs[.heading] as? Bool ?? false, depth: attrs[.depth] as? Int ?? 0,
      number: attrs[.number] as? Int, code: attrs[.codeBlock] as? Bool ?? false,
      codeBlockID: (attrs[.codeBlockID] as? String).flatMap(UUID.init(uuidString:)),
      quote: attrs[.quote] as? Bool ?? false,
      codeHeader: attrs[.codeHeader] as? Bool ?? false)
  }

  var isBlock: Bool { code || quote }

  static func sameBlock(_ a: Self, _ b: Self) -> Bool {
    NoteDocument.sameCodeBlock(a, b)
      || (a.quote && b.quote && a.depth == b.depth && !a.code && !b.code)
  }
}

/// Styles of paragraphs in a text storage, read from the attributes of their first character.
struct ParagraphStyles {
  let storage: NSAttributedString
  /// The style of the empty line after a final newline, which has no characters to hold it.
  let finalStyle: NoteDocument.Style

  var source: NSString { storage.string as NSString }

  func style(atParagraphStarting location: Int) -> NoteDocument.Style {
    location < storage.length
      ? NoteDocument.Style(attributes: storage.attributes(at: location, effectiveRange: nil))
      : finalStyle
  }

  /// The paragraph range containing `location`; the empty final line has a zero-length range.
  func paragraph(at location: Int) -> NSRange {
    if location >= source.length {
      return NSRange(location: source.length, length: 0)
    }
    return source.paragraphRange(for: NSRange(location: location, length: 0))
  }

  /// Whether a paragraph has no text besides its line break.
  func isEmpty(_ paragraph: NSRange) -> Bool {
    paragraph.length == 0
      || (paragraph.length == 1 && source.character(at: paragraph.location) == 10)
  }

  var endsWithNewline: Bool {
    source.length > 0 && source.character(at: source.length - 1) == 10
  }

  func previous(_ paragraph: NSRange) -> NSRange? {
    paragraph.location > 0 ? self.paragraph(at: paragraph.location - 1) : nil
  }

  func next(_ paragraph: NSRange) -> NSRange? {
    let end = NSMaxRange(paragraph)
    if end < source.length { return self.paragraph(at: end) }
    if paragraph.length > 0, endsWithNewline, end == source.length {
      return NSRange(location: end, length: 0)
    }
    return nil
  }

  /// Space above and below a paragraph: a block's margin and padding at its first and last line.
  func spacing(of paragraph: NSRange) -> (before: CGFloat, after: CGFloat) {
    let style = style(atParagraphStarting: paragraph.location)
    guard style.isBlock else { return (0, 0) }
    let opens =
      previous(paragraph).map {
        !NoteDocument.Style.sameBlock(self.style(atParagraphStarting: $0.location), style)
      } ?? true
    let closes =
      next(paragraph).map {
        !NoteDocument.Style.sameBlock(style, self.style(atParagraphStarting: $0.location))
      } ?? true
    let outer = BlockMetrics.margin + BlockMetrics.padding
    return (opens ? outer : 0, closes ? outer : 0)
  }

  /// The whole block around `paragraph`, as a character range of complete paragraphs.
  func block(around paragraph: NSRange) -> NSRange {
    let style = style(atParagraphStarting: paragraph.location)
    var start = paragraph
    while let before = previous(start),
      NoteDocument.Style.sameBlock(self.style(atParagraphStarting: before.location), style)
    {
      start = before
    }
    var end = paragraph
    while let after = next(end),
      NoteDocument.Style.sameBlock(style, self.style(atParagraphStarting: after.location))
    {
      end = after
    }
    return NSRange(location: start.location, length: NSMaxRange(end) - start.location)
  }
}

/// Keeps paragraph spacing at block edges current as the text changes, including IME
/// marked text, by fixing only the edited paragraphs and their neighbors.
final class BlockSpacing: NSObject, NSTextStorageDelegate, NSLayoutManagerDelegate {
  nonisolated(unsafe) var finalStyle = NoteDocument.Style()
  /// Attributes the first line (the title) always has, whatever was typed or pasted into it.
  nonisolated(unsafe) var titleAttributes: [NSAttributedString.Key: Any] = [:]
  /// Space above the title. TextKit ignores a paragraph style's spacing before the first
  /// paragraph, so the layout manager asks for it here.
  nonisolated(unsafe) var titleSpacingBefore: CGFloat = 0

  func layoutManager(
    _ layoutManager: NSLayoutManager, paragraphSpacingBeforeGlyphAt glyphIndex: Int,
    withProposedLineFragmentRect rect: NSRect
  ) -> CGFloat {
    let index = layoutManager.characterIndexForGlyph(at: glyphIndex)
    if index == 0 { return titleSpacingBefore }
    guard let storage = layoutManager.textStorage, index < storage.length else { return 0 }
    let source = storage.string as NSString
    guard source.paragraphRange(for: NSRange(location: index, length: 0)).location == index else {
      return 0
    }
    let style =
      storage.attribute(.paragraphStyle, at: index, effectiveRange: nil) as? NSParagraphStyle
    return style?.paragraphSpacingBefore ?? 0
  }
  /// Bumped whenever characters change, so cached line ranges know to rebuild.
  nonisolated(unsafe) private(set) var version = 0

  /// Title attributes go on before AppKit fixes attributes, so the font fallback for
  /// characters the title font lacks (Japanese, for one) still applies afterwards.
  func textStorage(
    _ textStorage: NSTextStorage, willProcessEditing editedMask: NSTextStorageEditActions,
    range editedRange: NSRange, changeInLength delta: Int
  ) {
    let styles = ParagraphStyles(storage: textStorage, finalStyle: finalStyle)
    guard textStorage.length > 0, !titleAttributes.isEmpty else { return }
    let title = styles.paragraph(at: 0)
    guard editedRange.location <= NSMaxRange(title), title.length > 0 else { return }
    // Added rather than set, so IME marked text keeps its underline.
    for key in Self.bodyKeys { textStorage.removeAttribute(key, range: title) }
    textStorage.addAttributes(titleAttributes, range: title)
  }

  func textStorage(
    _ textStorage: NSTextStorage, didProcessEditing editedMask: NSTextStorageEditActions,
    range editedRange: NSRange, changeInLength delta: Int
  ) {
    if editedMask.contains(.editedCharacters) { version += 1 }
    fix(textStorage, around: editedRange)
  }

  /// Keys of body formatting that the title line never carries.
  private static let bodyKeys: [NSAttributedString.Key] = [
    .heading, .depth, .number, .codeBlock, .codeBlockID, .quote, .codeHeader, .decorations,
    .strikethroughStyle, .link, .linkMode, .baselineOffset,
  ]

  func fix(_ storage: NSTextStorage, around range: NSRange) {
    let styles = ParagraphStyles(storage: storage, finalStyle: finalStyle)
    guard storage.length > 0 else { return }
    var paragraph = styles.paragraph(at: min(range.location, storage.length - 1))
    if let before = styles.previous(paragraph) { paragraph = before }
    let end = NSMaxRange(range)
    while true {
      // The title line keeps its own spacing.
      if paragraph.length > 0, paragraph.location > 0 {
        apply(styles.spacing(of: paragraph), to: paragraph, in: storage)
      }
      guard NSMaxRange(paragraph) < storage.length else { break }
      let next = styles.paragraph(at: NSMaxRange(paragraph))
      // Stop after the first paragraph past the edit: it is the edit's lower neighbor.
      if paragraph.location > end { break }
      paragraph = next
    }
  }

  private func apply(
    _ spacing: (before: CGFloat, after: CGFloat), to paragraph: NSRange, in storage: NSTextStorage
  ) {
    storage.enumerateAttribute(.paragraphStyle, in: paragraph) { value, part, _ in
      guard let style = value as? NSParagraphStyle,
        style.paragraphSpacingBefore != spacing.before || style.paragraphSpacing != spacing.after
      else { return }
      let updated = style.mutableCopy() as! NSMutableParagraphStyle
      updated.paragraphSpacingBefore = spacing.before
      updated.paragraphSpacing = spacing.after
      storage.addAttribute(.paragraphStyle, value: updated, range: part)
    }
  }
}

/// Draws what plain text layout does not: code block backgrounds, quote bars, list markers
/// and the code language placeholder. Only the paragraphs being drawn are visited.
final class BlockLayoutManager: NSLayoutManager {
  nonisolated(unsafe) var metrics = EditorMetrics()
  nonisolated(unsafe) var theme = EditorTheme()
  nonisolated(unsafe) var finalStyle = NoteDocument.Style()
  /// Font and position of the title line, for its placeholder.
  nonisolated(unsafe) var titleFont = NSFont.systemFont(ofSize: 30, weight: .semibold)
  nonisolated(unsafe) var titleTop: CGFloat = 0

  /// Draws list markers and placeholders for the text within `rect` (text container
  /// coordinates). The text view calls this, as numbers can reach past the container's left
  /// edge, where the layout manager's own drawing is clipped.
  func drawMarkers(in rect: NSRect, at origin: NSPoint) {
    guard let container = textContainers.first else { return }
    drawMarkers(glyphRange(forBoundingRect: rect, in: container), at: origin)
  }

  /// Code and quote blocks within `rect` (text container coordinates), with the rectangle
  /// each one fills. The text view draws them, as they reach past the container's left edge.
  func blocks(in rect: NSRect) -> [(style: NoteDocument.Style, rect: NSRect)] {
    guard let container = textContainers.first else { return [] }
    return visibleBlocks(glyphRange(forBoundingRect: rect, in: container))
  }

  private var styles: ParagraphStyles? {
    textStorage.map { ParagraphStyles(storage: $0, finalStyle: finalStyle) }
  }

  /// Paragraphs overlapping the glyphs being drawn, including the empty final line.
  private func paragraphs(_ glyphs: NSRange, _ styles: ParagraphStyles) -> [NSRange] {
    let chars = characterRange(forGlyphRange: glyphs, actualGlyphRange: nil)
    var result: [NSRange] = []
    var paragraph = styles.paragraph(at: chars.location)
    while true {
      result.append(paragraph)
      guard paragraph.length > 0, NSMaxRange(paragraph) <= NSMaxRange(chars),
        let next = styles.next(paragraph)
      else { break }
      paragraph = next
    }
    return result
  }

  /// The line box of a paragraph's first line, in text container coordinates.
  private func firstLine(_ paragraph: NSRange) -> NSRect {
    guard paragraph.length > 0 else { return extraLineFragmentRect }
    return lineFragmentRect(
      forGlyphAt: glyphIndexForCharacter(at: paragraph.location), effectiveRange: nil)
  }

  /// Rectangles of the code and quote blocks touching the drawn glyphs, in container coordinates.
  private func visibleBlocks(_ glyphs: NSRange) -> [(style: NoteDocument.Style, rect: NSRect)] {
    guard let styles, let container = textContainers.first else { return [] }
    var result: [(style: NoteDocument.Style, rect: NSRect)] = []
    var covered = -1
    for paragraph in paragraphs(glyphs, styles) where paragraph.location > covered {
      let style = styles.style(atParagraphStarting: paragraph.location)
      guard style.isBlock else { continue }
      let block = styles.block(around: paragraph)
      covered = NSMaxRange(block)
      var rect = NSRect.null
      if block.length > 0 {
        let range = glyphRange(forCharacterRange: block, actualCharacterRange: nil)
        var glyph = range.location
        while glyph < NSMaxRange(range) {
          var line = NSRange()
          rect = rect.union(lineFragmentRect(forGlyphAt: glyph, effectiveRange: &line))
          glyph = NSMaxRange(line)
        }
      }
      // A block ending on the empty final line also covers that line.
      let endsOnFinalLine =
        NSMaxRange(block) == styles.source.length && styles.endsWithNewline
        && NoteDocument.Style.sameBlock(style, finalStyle)
      if endsOnFinalLine || block.length == 0 {
        let extra = extraLineFragmentRect
        rect = rect.union(
          extra.height > 0
            ? extra
            : NSRect(
              x: 0, y: rect.isNull ? 0 : rect.maxY, width: 0, height: CGFloat(metrics.lineHeight)))
      }
      guard !rect.isNull else { continue }
      // Line boxes include the block's margin; keep only the padded area.
      let top = rect.minY + BlockMetrics.margin
      let bottom = rect.maxY - (endsOnFinalLine ? -BlockMetrics.padding : BlockMetrics.margin)
      let left = CGFloat(style.depth) * BlockMetrics.indent
      let right = container.size.width
      result.append(
        (style, NSRect(x: left, y: top, width: max(0, right - left), height: max(0, bottom - top))))
    }
    return result
  }

  private func drawMarkers(_ glyphs: NSRange, at origin: NSPoint) {
    guard let styles else { return }
    let markerFont = theme.font(size: CGFloat(metrics.fontSize) - 1)
    let headerFont = theme.codeFont(size: max(9, CGFloat(metrics.fontSize) - 2), header: true)
    let lineHeight = CGFloat(metrics.lineHeight)
    for paragraph in paragraphs(glyphs, styles) {
      let line = firstLine(paragraph)
      if paragraph.location == 0 {
        if styles.isEmpty(paragraph) {
          ("タイトル" as NSString).draw(
            at: NSPoint(x: origin.x, y: origin.y + line.minY + titleTop),
            withAttributes: [.font: titleFont, .foregroundColor: NSColor.placeholderTextColor])
        }
        continue
      }
      let style = styles.style(atParagraphStarting: paragraph.location)
      if style.code && style.codeHeader {
        // An empty language line shows what to write there.
        guard styles.isEmpty(paragraph) else { continue }
        let opens = styles.spacing(of: paragraph).before > 0
        let top = line.minY + (opens ? BlockMetrics.margin + BlockMetrics.padding : 0)
        let y = origin.y + top + (lineHeight - headerFont.ascender + headerFont.descender) / 2
        ("言語" as NSString).draw(
          at: NSPoint(
            x: origin.x + CGFloat(style.depth) * BlockMetrics.indent + BlockMetrics.inset, y: y),
          withAttributes: [.font: headerFont, .foregroundColor: theme.codeHeader])
        continue
      }
      guard style.depth > 0, !style.heading, !style.isBlock else { continue }
      let height = max(lineHeight, ceil(markerFont.ascender - markerFont.descender))
      let y =
        origin.y + line.minY
        + (min(line.height, height) - markerFont.ascender + markerFont.descender) / 2
      let marker = (style.number.map { "\($0)." } ?? "•") as NSString
      let attributes: [NSAttributedString.Key: Any] = [
        .font: markerFont, .foregroundColor: theme.secondary,
      ]
      let width = marker.size(withAttributes: attributes).width
      let text = origin.x + CGFloat(style.depth) * BlockMetrics.indent
      // Bullets hang at the parent's text edge; numbers right-align so their periods line up.
      let x =
        style.number == nil
        ? text - BlockMetrics.bulletOffset
        : text - BlockMetrics.numberGap - width
      marker.draw(at: NSPoint(x: x, y: y), withAttributes: attributes)
    }
  }
}
