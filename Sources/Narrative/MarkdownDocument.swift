import Foundation

extension LegacyDocument {
  init(markdown: String) {
    let source = markdown[...]
    var remaining = source
    while !remaining.isEmpty {
      let line = Self.takeLine(from: &remaining)
      if let fence = Self.fence(in: line.text) {
        var code = ""
        var closing: String?
        while !remaining.isEmpty {
          let candidate = Self.takeLine(from: &remaining)
          if let end = Self.fence(in: candidate.text), end.marker == fence.marker,
            end.length >= fence.length, end.suffix.allSatisfy({ $0 == " " || $0 == "\t" })
          {
            closing = candidate.text + candidate.ending
            break
          }
          code += candidate.text + candidate.ending
        }
        blocks.append(.codeBlock(opening: line.text + line.ending, content: code, closing: closing))
      } else if let heading = Markdown.headingPrefix(line.text) {
        let text = line.text as NSString
        let spacing = text.substring(
          with: NSRange(location: heading.level, length: heading.length - heading.level))
        blocks.append(
          .heading(
            level: heading.level, spacing: spacing,
            content: Self.parseInlines(text.substring(from: heading.length)), ending: line.ending))
      } else if let list = Markdown.listPrefix(line.text) {
        let text = line.text as NSString
        let indentation = text.substring(to: list.marker.location)
        let symbol = text.substring(with: list.marker)
        let marker: ListMarker =
          symbol.count == 1
          ? .bullet(symbol)
          : .ordered(number: String(symbol.dropLast()), separator: String(symbol.suffix(1)))
        let tail = text.substring(from: NSMaxRange(list.marker))
        let spacing = tail.prefix { $0 == " " || $0 == "\t" }
        blocks.append(
          .listItem(
            indentation: indentation, marker: marker, spacing: String(spacing),
            content: Self.parseInlines(String(tail.dropFirst(spacing.count))), ending: line.ending))
      } else {
        blocks.append(.paragraph(Self.parseInlines(line.text), ending: line.ending))
      }
    }
  }

  private static func takeLine(from remaining: inout Substring) -> (text: String, ending: String) {
    guard let end = remaining.firstIndex(where: \.isNewline) else {
      let last = String(remaining)
      remaining = remaining[remaining.endIndex...]
      return (last, "")
    }
    let line = (String(remaining[..<end]), String(remaining[end]))
    remaining = remaining[remaining.index(after: end)...]
    return line
  }

  private static func fence(in line: String) -> (marker: Character, length: Int, suffix: Substring)?
  {
    let indent = line.prefix { $0 == " " }.count
    guard indent < 4 else { return nil }
    let contents = line.dropFirst(indent)
    guard let first = contents.first, first == "`" || first == "~" else { return nil }
    let count = contents.prefix { $0 == first }.count
    guard count >= 3 else { return nil }
    let suffix = contents.dropFirst(count)
    guard first != "`" || !suffix.contains("`") else { return nil }
    return (first, count, suffix)
  }

  private static func parseInlines(_ line: String) -> [Inline] {
    let text = line as NSString
    var result: [Inline] = []
    var cursor = 0
    for mark in Markdown.marks(in: text, range: NSRange(location: 0, length: text.length)) {
      guard let before = mark.hidden.first, let after = mark.hidden.last else { continue }
      if before.location > cursor {
        result.append(
          .text(text.substring(with: NSRange(location: cursor, length: before.location - cursor))))
      }
      let value = text.substring(with: mark.body)
      if mark.style == "`" {
        result.append(.code(value))
      } else if !mark.style.isEmpty {
        let emphasis = Emphasis(delimiter: mark.style)
        result.append(
          .emphasis(
            emphasis, text: value,
            alternateDelimiter: mark.style == emphasis.delimiter ? nil : mark.style))
      } else {
        let suffix = text.substring(with: after)
        let destination = suffix.dropFirst(2).dropLast()
        let bracketed = destination.first == "<" && destination.last == ">"
        result.append(
          .link(
            label: value,
            destination: String(bracketed ? destination.dropFirst().dropLast() : destination),
            bracketedDestination: bracketed))
      }
      cursor = NSMaxRange(after)
    }
    if cursor < text.length { result.append(.text(text.substring(from: cursor))) }
    return result
  }
}
