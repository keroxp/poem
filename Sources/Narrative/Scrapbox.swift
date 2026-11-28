import AppKit

enum Scrapbox {
  struct Mark {
    let body: NSRange
    var hidden: [NSRange] = []
    var style = ""
    var link: URL?
  }

  private static let token = try! NSRegularExpression(
    pattern:
      #"`[^`\n]+`|\[(?:[^\[\]\n]|\[[^\[\]\n]*\])+\]|https?://[^\s\[\]<>]+|(?<![\p{L}\p{N}_])#[^\s\[\]<>、。！？，．]+"#
  )
  private static let address = try! NSRegularExpression(pattern: #"https?://[^\s]+"#)
  private static let style = try! NSRegularExpression(pattern: #"^([*/_\-]+)[ \t]+(.+)$"#)

  static func pageURL(_ title: String) -> URL? {
    var components = URLComponents()
    components.scheme = "narrative"
    components.host = "page"
    components.queryItems = [URLQueryItem(name: "title", value: title)]
    return components.url
  }

  static func marks(in text: NSString, range: NSRange) -> [Mark] {
    token.matches(in: text as String, options: .withTransparentBounds, range: range).flatMap {
      match -> [Mark] in
      let bounds = match.range
      let value = text.substring(with: bounds)
      if value.hasPrefix("`") {
        return [
          Mark(
            body: NSRange(location: bounds.location + 1, length: bounds.length - 2),
            hidden: edges(bounds), style: "`")
        ]
      }
      if value.hasPrefix("#") {
        return [Mark(body: bounds, link: pageURL(String(value.dropFirst())))]
      }
      if !value.hasPrefix("[") {
        return [Mark(body: bounds, link: URL(string: value))]
      }
      let inner = NSRange(location: bounds.location + 1, length: bounds.length - 2)
      let contents = text.substring(with: inner)
      let full = NSRange(location: 0, length: inner.length)
      if let match = style.firstMatch(in: contents, range: full) {
        let flags = (contents as NSString).substring(with: match.range(at: 1))
        let label = match.range(at: 2)
        let body = NSRange(location: inner.location + label.location, length: label.length)
        let hidden = [
          NSRange(location: bounds.location, length: label.location + 1), edges(bounds)[1],
        ]
        return [Mark(body: body, hidden: hidden, style: flags)] + marks(in: text, range: body)
      }
      if let match = address.firstMatch(in: contents, range: full) {
        let url = (contents as NSString).substring(with: match.range)
        var start = 0
        var end = inner.length
        let content = contents as NSString
        if match.range.location == 0 {
          start = NSMaxRange(match.range)
          while start < end && content.character(at: start) == 32 { start += 1 }
        } else {
          end = match.range.location
          while end > 0 && content.character(at: end - 1) == 32 { end -= 1 }
        }
        let label =
          start < end
          ? NSRange(location: inner.location + start, length: end - start)
          : NSRange(location: inner.location + match.range.location, length: match.range.length)
        return [
          Mark(
            body: label,
            hidden: [
              NSRange(location: bounds.location, length: label.location - bounds.location),
              NSRange(location: NSMaxRange(label), length: NSMaxRange(bounds) - NSMaxRange(label)),
            ], link: URL(string: url))
        ]
      }
      return [Mark(body: inner, hidden: edges(bounds), link: pageURL(contents))]
    }
  }

  private static func edges(_ bounds: NSRange) -> [NSRange] {
    [
      NSRange(location: bounds.location, length: 1),
      NSRange(location: NSMaxRange(bounds) - 1, length: 1),
    ]
  }

  static func indentLength(_ text: NSString, in line: NSRange) -> Int {
    var end = line.location
    while end < NSMaxRange(line), [9, 32].contains(text.character(at: end)) { end += 1 }
    return end - line.location
  }

  static func line(in text: NSString, at location: Int) -> NSRange {
    text.lineRange(for: NSRange(location: min(location, text.length), length: 0))
  }

  static func selectedLines(in text: NSString, selection: NSRange) -> NSRange {
    let start = line(in: text, at: selection.location).location
    let last = selection.length == 0 ? selection.location : NSMaxRange(selection) - 1
    return NSRange(location: start, length: NSMaxRange(line(in: text, at: last)) - start)
  }
}

extension Scrapbox {
  static func toMarkdown(_ source: String) -> String {
    var codeIndent: Int?
    return source.components(separatedBy: "\n").flatMap { line -> [String] in
      let text = line as NSString
      let all = NSRange(location: 0, length: text.length)
      let depth = indentLength(text, in: all)
      let body = text.substring(from: depth)
      var lines: [String] = []
      if let code = codeIndent {
        if depth > code || line.isEmpty {
          return [text.substring(from: min(code + 1, text.length))]
        }
        codeIndent = nil
        lines.append("```")
      }
      if body.hasPrefix("code:") {
        codeIndent = depth
        return lines + ["```", String(body.dropFirst(5))]
      }
      let contentRange = NSRange(location: depth, length: text.length - depth)
      let converted = replacing(
        in: text,
        edits: marks(in: text, range: contentRange).flatMap { mark -> [(NSRange, String)] in
          guard mark.hidden.count == 2 else { return [] }
          let prefix: String
          let suffix: String
          if let link = mark.link {
            prefix = "["
            suffix = "](<" + link.absoluteString + ">)"
          } else {
            let style = mark.style
            if style == "`" { return [] }
            let strong = style.contains("*") ? "**" : ""
            let italic = style.contains("/") ? "*" : ""
            let strike = style.contains("-") ? "~~" : ""
            prefix = strike + strong + italic
            suffix = italic + strong + strike
          }
          return [(mark.hidden[0], prefix), (mark.hidden[1], suffix)]
        })
      if depth > 0 && !body.isEmpty {
        lines.append(
          String(repeating: "  ", count: depth - 1) + "- " + String(converted.dropFirst(depth)))
      } else {
        lines.append(converted)
      }
      return lines
    }.joined(separator: "\n") + (codeIndent == nil ? "" : "\n```")
  }

  private static func replacing(in source: NSString, edits: [(NSRange, String)]) -> String {
    let text = NSMutableString(string: source)
    for (range, replacement) in edits.sorted(by: { $0.0.location > $1.0.location }) {
      text.replaceCharacters(in: range, with: replacement)
    }
    return text as String
  }
}
