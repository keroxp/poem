import Foundation

/// Turns pasted Markdown or Scrapbox text into note paragraphs.
enum PasteImport {
  enum Format { case markdown, scrapbox }

  typealias Paragraph = NoteDocument.Paragraph
  typealias Run = NoteDocument.Run

  // MARK: Detection

  private static func regex(_ pattern: String) -> NSRegularExpression {
    try! NSRegularExpression(pattern: pattern, options: [.anchorsMatchLines])
  }

  private static let markdownSignals: [(NSRegularExpression, Double)] = [
    (regex(#"^#{1,6}[ \t]+\S"#), 2),
    (regex(#"^[ \t]*(```|~~~)"#), 2),
    (regex(#"^[ \t]*[-*+][ \t]+\S"#), 1),
    (regex(#"^[ \t]*\d+[.)][ \t]+\S"#), 1),
    (regex(#"\*\*[^*\n]+\*\*"#), 2),
    (regex(#"~~[^~\n]+~~"#), 2),
    (regex(#"!?\[[^\]\n]+\]\([^)\n]+\)"#), 2),
  ]

  private static let scrapboxSignals: [(NSRegularExpression, Double)] = [
    (regex(#"^[ \t]*code:\S*[ \t]*$"#), 2),
    (regex(#"\[[*/\-_]+[ \t]+[^\]\n]+\]"#), 2),
    (regex(#"\[[^\]\n]*[ \t]https?://[^\]\s]+\]|\[https?://[^\]\s]+[ \t][^\]\n]+\]"#), 2),
    (regex(#"\[[^\]\[\n*/\-_`][^\]\[\n]*\](?!\()"#), 1),
  ]
  private static let scrapboxIndent = regex(#"^[ \t]+(?![-*+][ \t]|\d+[.)][ \t])\S"#)
  // Scrapbox copies indentation as tabs, so tab-indented lines alone point to Scrapbox.
  private static let scrapboxTabIndent = regex(#"^\t+(?![-*+][ \t]|\d+[.)][ \t])\S"#)

  private static func score(_ text: String, _ signals: [(NSRegularExpression, Double)]) -> Double {
    let range = NSRange(location: 0, length: (text as NSString).length)
    return signals.reduce(0) { $0 + Double($1.0.numberOfMatches(in: text, range: range)) * $1.1 }
  }

  private static let codeLine = regex(#"[{;]\s*$|^\s*[}\])]+[;,]?\s*$"#)

  /// Source code is also tab-indented; braces and semicolons at line ends give it away.
  private static func looksLikeCode(_ text: String) -> Bool {
    codeLine.firstMatch(in: text, range: NSRange(location: 0, length: (text as NSString).length))
      != nil
  }

  /// The markup the text is written in, or nil when it reads as plain text.
  static func detect(_ text: String) -> Format? {
    let markdown = score(text, markdownSignals)
    var scrapbox = score(text, scrapboxSignals)
    let range = NSRange(location: 0, length: (text as NSString).length)
    if scrapbox > 0 {
      scrapbox += Double(scrapboxIndent.numberOfMatches(in: text, range: range))
    } else if !looksLikeCode(text) {
      scrapbox += 2 * Double(scrapboxTabIndent.numberOfMatches(in: text, range: range))
    }
    guard max(markdown, scrapbox) >= 2 else { return nil }
    return scrapbox > markdown ? .scrapbox : .markdown
  }

  static func paragraphs(from text: String, as format: Format) -> [Paragraph] {
    let lines = text.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n")
    let rows = format == .markdown ? markdown(lines) : scrapbox(lines)
    return tidy(rows)
  }

  /// Collapses runs of blank lines and trims blank lines at both ends.
  private static func tidy(_ rows: [Paragraph]) -> [Paragraph] {
    var result: [Paragraph] = []
    for row in rows {
      let blank = row.text.isEmpty && !row.style.code && !row.style.quote
      if blank, result.last.map({ $0.text.isEmpty && !$0.style.code && !$0.style.quote }) ?? true {
        continue
      }
      result.append(row)
    }
    while let last = result.last, last.text.isEmpty, !last.style.code, !last.style.quote {
      result.removeLast()
    }
    return result
  }

  // MARK: Markdown

  private static func leadingWidth(_ line: Substring) -> Int {
    line.prefix { $0 == " " || $0 == "\t" }.reduce(0) { $0 + ($1 == "\t" ? 4 : 1) }
  }

  private static let listItem = regex(#"^([ \t]*)([-*+]|(\d+)[.)])[ \t]+(.*)$"#)
  private static let heading = regex(#"^#{1,6}[ \t]+(.*?)[ \t]*#*[ \t]*$"#)
  private static let fence = regex(#"^([ \t]*)(`{3,}|~{3,})[ \t]*([^`\s]*)"#)
  private static let rule = regex(#"^[ \t]*([-*_])([ \t]*\1){2,}[ \t]*$"#)

  private static func groups(_ re: NSRegularExpression, _ line: String) -> [String?]? {
    let text = line as NSString
    guard let match = re.firstMatch(in: line, range: NSRange(location: 0, length: text.length))
    else { return nil }
    return (0..<match.numberOfRanges).map {
      let range = match.range(at: $0)
      return range.location == NSNotFound ? nil : text.substring(with: range)
    }
  }

  private static func markdown(_ lines: [String]) -> [Paragraph] {
    var rows: [Paragraph] = []
    // Indentation widths of the open list levels, outermost first.
    var levels: [Int] = []
    var i = 0
    while i < lines.count {
      let line = lines[i]
      if let parts = groups(fence, line) {
        let indent = leadingWidth(Substring(parts[1] ?? ""))
        let marker = parts[2] ?? "```"
        // An indented fence belongs to the list item above it.
        let depth: Int
        if indent == 0 || levels.isEmpty {
          levels = []
          depth = 0
        } else {
          depth = levels.lastIndex { $0 < indent }.map { $0 + 2 } ?? 1
        }
        let id = UUID()
        var block = [
          Paragraph(
            style: .init(depth: depth, code: true, codeBlockID: id, codeHeader: true),
            runs: [Run(text: parts[3] ?? "")])
        ]
        i += 1
        while i < lines.count {
          let body = lines[i]
          let trimmed = body.drop { $0 == " " || $0 == "\t" }
          let tick = marker.first!
          let run = trimmed.prefix(while: { $0 == tick }).count
          if run >= marker.count,
            trimmed.dropFirst(run).allSatisfy({ $0 == " " || $0 == "\t" })
          {
            i += 1
            break
          }
          var code = Substring(body)
          var removed = 0
          while removed < indent, let first = code.first, first == " " || first == "\t" {
            code = code.dropFirst()
            removed += first == "\t" ? 4 : 1
          }
          block.append(
            Paragraph(
              style: .init(depth: depth, code: true, codeBlockID: id),
              runs: [Run(text: String(code))]))
          i += 1
        }
        if block.count == 1 {
          block.append(Paragraph(style: .init(depth: depth, code: true, codeBlockID: id)))
        }
        rows += block
        continue
      }
      i += 1
      let trimmed = line.trimmingCharacters(in: .whitespaces)
      if trimmed.isEmpty {
        rows.append(Paragraph())
        continue
      }
      if groups(rule, line) != nil {
        levels = []
        rows.append(Paragraph())
        continue
      }
      if let parts = groups(heading, line) {
        levels = []
        rows.append(
          Paragraph(style: .init(heading: true), runs: markdownInline(parts[1] ?? "")))
        continue
      }
      if let parts = groups(listItem, line) {
        let indent = leadingWidth(Substring(parts[1] ?? ""))
        while let last = levels.last, last > indent { levels.removeLast() }
        if levels.last != indent { levels.append(indent) }
        var style = NoteDocument.Style(depth: levels.count)
        style.number = parts[3].flatMap { Int($0) }
        rows.append(Paragraph(style: style, runs: markdownInline(parts[4] ?? "")))
        continue
      }
      if trimmed.hasPrefix(">") {
        levels = []
        var body = trimmed.drop { $0 == ">" }
        if body.first == " " { body = body.dropFirst() }
        rows.append(
          Paragraph(style: .init(quote: true), runs: markdownInline(String(body))))
        continue
      }
      // Lines indented under a list item continue that item's level.
      let indent = leadingWidth(Substring(line))
      if indent > 0, !levels.isEmpty {
        rows.append(
          Paragraph(style: .init(depth: levels.count), runs: markdownInline(trimmed)))
        continue
      }
      levels = []
      rows.append(Paragraph(runs: markdownInline(trimmed)))
    }
    return rows
  }

  /// Parses Markdown inline syntax: emphasis, strikethrough, code spans, links and escapes.
  static func markdownInline(_ text: String) -> [Run] {
    merge(inline(Array(text), decorations: [], link: nil))
  }

  private static func inline(
    _ chars: [Character], decorations: Set<NoteDocument.Decoration>, link: String?
  ) -> [Run] {
    var runs: [Run] = []
    var buffer = ""
    func flush() {
      if !buffer.isEmpty { runs.append(Run(text: buffer, decorations: decorations, link: link)) }
      buffer = ""
    }
    func find(_ token: [Character], from start: Int) -> Int? {
      var j = start
      while j + token.count <= chars.count {
        if chars[j] == "\\" {
          j += 2
          continue
        }
        if Array(chars[j..<j + token.count]) == token, j > start, chars[j - 1] != " " {
          return j
        }
        j += 1
      }
      return nil
    }
    var i = 0
    while i < chars.count {
      let c = chars[i]
      if c == "\\", i + 1 < chars.count, chars[i + 1].isPunctuation || chars[i + 1].isSymbol {
        buffer.append(chars[i + 1])
        i += 2
        continue
      }
      if c == "`" {
        var n = 0
        while i + n < chars.count, chars[i + n] == "`" { n += 1 }
        let ticks = [Character](repeating: "`", count: n)
        var j = i + n
        var end: Int?
        while j + n <= chars.count {
          if Array(chars[j..<j + n]) == ticks, j + n == chars.count || chars[j + n] != "`" {
            end = j
            break
          }
          j += 1
        }
        if let end {
          flush()
          var code = String(chars[(i + n)..<end])
          if code.count > 1, code.hasPrefix(" "), code.hasSuffix(" ") {
            code = String(code.dropFirst().dropLast())
          }
          runs.append(Run(text: code, decorations: decorations.union([.code]), link: link))
          i = end + n
          continue
        }
      }
      if c == "[" || (c == "!" && i + 1 < chars.count && chars[i + 1] == "["), link == nil {
        let open = c == "!" ? i + 1 : i
        if let close = chars[(open + 1)...].firstIndex(of: "]"), close + 1 < chars.count,
          chars[close + 1] == "(", let end = chars[(close + 2)...].firstIndex(of: ")")
        {
          var target = String(chars[(close + 2)..<end]).trimmingCharacters(in: .whitespaces)
          if let space = target.firstIndex(of: " ") { target = String(target[..<space]) }
          target = target.trimmingCharacters(in: CharacterSet(charactersIn: "<>"))
          flush()
          let label = Array(chars[(open + 1)..<close])
          runs += inline(
            label.isEmpty ? Array(target) : label, decorations: decorations, link: target)
          i = end + 1
          continue
        }
      }
      if c == "<", link == nil, let end = chars[(i + 1)...].firstIndex(of: ">") {
        let target = String(chars[(i + 1)..<end])
        if target.hasPrefix("http://") || target.hasPrefix("https://") {
          flush()
          runs.append(Run(text: target, decorations: decorations, link: target))
          i = end + 1
          continue
        }
      }
      let emphasis: [(String, Set<NoteDocument.Decoration>)] = [
        ("***", [.bold, .italic]), ("___", [.bold, .italic]), ("**", [.bold]), ("__", [.bold]),
        ("~~", [.strike]), ("*", [.italic]), ("_", [.italic]),
      ]
      if let (token, added) = emphasis.first(where: { token, _ in
        let t = Array(token)
        return i + t.count < chars.count && Array(chars[i..<i + t.count]) == t
          && chars[i + t.count] != " "
          // `_` inside words (snake_case) is not emphasis.
          && !(token.hasPrefix("_") && i > 0 && (chars[i - 1].isLetter || chars[i - 1].isNumber))
      }), let end = find(Array(token), from: i + token.count) {
        flush()
        runs += inline(
          Array(chars[(i + token.count)..<end]), decorations: decorations.union(added), link: link)
        i = end + token.count
        continue
      }
      buffer.append(c)
      i += 1
    }
    flush()
    return runs
  }

  /// The runs covering UTF-16 offsets `range` of a paragraph.
  static func slice(_ runs: [Run], _ range: Range<Int>) -> [Run] {
    var result: [Run] = []
    var offset = 0
    for run in runs {
      let text = run.text as NSString
      let start = max(range.lowerBound, offset)
      let end = min(range.upperBound, offset + text.length)
      if start < end {
        var part = run
        part.text = text.substring(with: NSRange(location: start - offset, length: end - start))
        result.append(part)
      }
      offset += text.length
    }
    return result
  }

  static func merge(_ runs: [Run]) -> [Run] {
    var result: [Run] = []
    for run in runs where !run.text.isEmpty {
      if let last = result.last, last.decorations == run.decorations, last.link == run.link,
        last.linkMode == run.linkMode
      {
        result[result.count - 1].text += run.text
      } else {
        result.append(run)
      }
    }
    return result
  }

  // MARK: Scrapbox

  private static let scrapboxHeading = regex(#"^\[(\*{2,})[ \t]+(.+)\]$"#)
  private static let codeStart = regex(#"^code:(.*)$"#)

  private static func scrapbox(_ lines: [String]) -> [Paragraph] {
    var rows: [Paragraph] = []
    var i = 0
    while i < lines.count {
      let line = lines[i]
      let depth = line.prefix { $0 == " " || $0 == "\t" }.count
      let body = String(line.dropFirst(depth))
      i += 1
      if let parts = groups(codeStart, body) {
        let id = UUID()
        rows.append(
          Paragraph(
            style: .init(depth: depth, code: true, codeBlockID: id, codeHeader: true),
            runs: [Run(text: (parts[1] ?? "").trimmingCharacters(in: .whitespaces))]))
        var any = false
        while i < lines.count {
          let next = lines[i]
          let indent = next.prefix { $0 == " " || $0 == "\t" }.count
          guard indent > depth, !next.trimmingCharacters(in: .whitespaces).isEmpty else { break }
          rows.append(
            Paragraph(
              style: .init(depth: depth, code: true, codeBlockID: id),
              runs: [Run(text: String(next.dropFirst(depth + 1)))]))
          any = true
          i += 1
        }
        if !any { rows.append(Paragraph(style: .init(depth: depth, code: true, codeBlockID: id))) }
        continue
      }
      if body.isEmpty {
        rows.append(Paragraph())
        continue
      }
      if body.hasPrefix(">") {
        var quoted = body.dropFirst()
        if quoted.first == " " { quoted = quoted.dropFirst() }
        rows.append(
          Paragraph(style: .init(depth: depth, quote: true), runs: scrapboxInline(String(quoted))))
        continue
      }
      if depth == 0, let parts = groups(scrapboxHeading, body) {
        rows.append(
          Paragraph(style: .init(heading: true), runs: scrapboxInline(parts[2] ?? "")))
        continue
      }
      rows.append(Paragraph(style: .init(depth: depth), runs: scrapboxInline(body)))
    }
    return rows
  }

  /// Parses Scrapbox inline syntax with the same tokenizer the app uses for Scrapbox text.
  static func scrapboxInline(_ text: String) -> [Run] {
    let source = text as NSString
    let length = source.length
    guard length > 0 else { return [] }
    var hidden = [Bool](repeating: false, count: length)
    var decorations = [Set<NoteDocument.Decoration>](repeating: [], count: length)
    var links = [String?](repeating: nil, count: length)
    for mark in Scrapbox.marks(in: source, range: NSRange(location: 0, length: length)) {
      for range in mark.hidden {
        for k in range.location..<min(length, NSMaxRange(range)) { hidden[k] = true }
      }
      var added: Set<NoteDocument.Decoration> = []
      if mark.style.contains("*") { added.insert(.bold) }
      if mark.style.contains("/") { added.insert(.italic) }
      if mark.style.contains("-") { added.insert(.strike) }
      if mark.style == "`" { added.insert(.code) }
      for k in mark.body.location..<min(length, NSMaxRange(mark.body)) {
        decorations[k].formUnion(added)
        if let url = mark.link { links[k] = url.absoluteString }
      }
    }
    var runs: [Run] = []
    var k = 0
    while k < length {
      guard !hidden[k] else {
        k += 1
        continue
      }
      var end = k + 1
      while end < length, !hidden[end], decorations[end] == decorations[k], links[end] == links[k] {
        end += 1
      }
      runs.append(
        Run(
          text: source.substring(with: NSRange(location: k, length: end - k)),
          decorations: decorations[k], link: links[k]))
      k = end
    }
    return merge(runs)
  }
}
