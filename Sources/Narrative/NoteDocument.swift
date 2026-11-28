import Foundation

struct NoteDocument: Codable, Equatable {
  struct Style: Codable, Equatable {
    var heading = false
    var depth = 0
    var number: Int?
    var code = false
    var codeBlockID: UUID?
    var quote = false
    /// The first line of a code block, holding its hand-written language name.
    var codeHeader = false
  }

  enum Decoration: String, Codable, CaseIterable { case bold, italic, strike, code }

  enum LinkMode: String, Codable { case automatic, suppressed }

  struct Run: Codable, Equatable {
    var text: String
    var decorations: Set<Decoration> = []
    var link: String?
    var linkMode: LinkMode?
  }

  struct Paragraph: Codable, Equatable {
    var style = Style()
    var runs: [Run] = []
    var text: String { runs.map(\.text).joined() }
  }

  // AppKit exposes a linear text buffer. The document owns an ordered tree.
  private struct Node: Codable, Equatable {
    var runs: [Run]
    var heading: Bool
    var number: Int?
    var code: Bool
    var codeBlockID: UUID?
    var children: [Node]
    var extraIndent: Int?
    var quote: Bool?
    var codeHeader: Bool?

    private enum StoredKind: String, Codable { case text, quote, code }
    private enum CodingKeys: String, CodingKey {
      case runs, heading, number, code, codeBlockID, children, extraIndent, quote, codeHeader, kind
    }

    init(
      runs: [Run], heading: Bool, number: Int?, code: Bool, codeBlockID: UUID?,
      children: [Node], extraIndent: Int?, quote: Bool?, codeHeader: Bool?
    ) {
      self.runs = runs
      self.heading = heading
      self.number = number
      self.code = code
      self.codeBlockID = codeBlockID
      self.children = children
      self.extraIndent = extraIndent
      self.quote = quote
      self.codeHeader = codeHeader
    }

    init(from decoder: Decoder) throws {
      let values = try decoder.container(keyedBy: CodingKeys.self)
      runs = try values.decode([Run].self, forKey: .runs)
      let kind = try values.decodeIfPresent(StoredKind.self, forKey: .kind)
      heading = try values.decodeIfPresent(Bool.self, forKey: .heading) ?? false
      code =
        try kind.map { $0 == .code } ?? values.decodeIfPresent(Bool.self, forKey: .code) ?? false
      quote = try kind.map { $0 == .quote } ?? values.decodeIfPresent(Bool.self, forKey: .quote)
      number = try values.decodeIfPresent(Int.self, forKey: .number)
      codeBlockID = try values.decodeIfPresent(UUID.self, forKey: .codeBlockID)
      codeHeader = try values.decodeIfPresent(Bool.self, forKey: .codeHeader)
      children = try values.decodeIfPresent([Node].self, forKey: .children) ?? []
      extraIndent = try values.decodeIfPresent(Int.self, forKey: .extraIndent)
    }

    func encode(to encoder: Encoder) throws {
      var values = encoder.container(keyedBy: CodingKeys.self)
      try values.encode(runs, forKey: .runs)
      // Keep both representations readable while checkouts use different schema versions.
      try values.encode(heading, forKey: .heading)
      try values.encode(code, forKey: .code)
      try values.encode(code ? StoredKind.code : quote == true ? .quote : .text, forKey: .kind)
      try values.encodeIfPresent(number, forKey: .number)
      try values.encodeIfPresent(codeBlockID, forKey: .codeBlockID)
      try values.encode(children, forKey: .children)
      try values.encodeIfPresent(extraIndent, forKey: .extraIndent)
      try values.encodeIfPresent(quote, forKey: .quote)
      try values.encodeIfPresent(codeHeader, forKey: .codeHeader)
    }
  }

  private var roots: [Node] = []
  private enum Keys: CodingKey { case roots }

  var paragraphs: [Paragraph] {
    get {
      var result: [Paragraph] = []
      func append(_ nodes: [Node], depth: Int) {
        for node in nodes {
          let level = depth + (node.extraIndent ?? 0)
          let style = Style(
            heading: level == 0 && node.heading, depth: level, number: node.number,
            code: node.code, codeBlockID: node.codeBlockID, quote: node.quote ?? false,
            codeHeader: node.code && node.codeHeader == true)
          result.append(Paragraph(style: style, runs: node.runs))
          append(node.children, depth: level + 1)
        }
      }
      append(roots, depth: 0)
      return result.isEmpty ? [Paragraph()] : result
    }
    set {
      let rows = newValue.isEmpty ? [Paragraph()] : newValue
      var index = 0
      func siblings(parentDepth: Int) -> [Node] {
        var nodes: [Node] = []
        while index < rows.count {
          let row = rows[index]
          let level = max(0, row.style.depth)
          guard level > parentDepth else { break }
          index += 1
          let extra = level - parentDepth - 1
          nodes.append(
            Node(
              runs: row.runs, heading: level == 0 && row.style.heading, number: row.style.number,
              code: row.style.code, codeBlockID: row.style.codeBlockID,
              children: siblings(parentDepth: level),
              extraIndent: extra > 0 ? extra : nil,
              quote: row.style.quote ? true : nil,
              codeHeader: row.style.code && row.style.codeHeader ? true : nil))
        }
        return nodes
      }
      roots = siblings(parentDepth: -1)
    }
  }

  init(from decoder: Decoder) throws {
    let values = try decoder.container(keyedBy: Keys.self)
    roots = try values.decode([Node].self, forKey: .roots)
    paragraphs = paragraphs
    if roots.isEmpty { paragraphs = [Paragraph()] }
  }

  func encode(to encoder: Encoder) throws {
    var values = encoder.container(keyedBy: Keys.self)
    try values.encode(roots, forKey: .roots)
  }

  func subtreeEnd(at index: Int) -> Int {
    let paragraphs = paragraphs
    let depth = paragraphs[index].style.depth
    var end = index + 1
    while end < paragraphs.count && paragraphs[end].style.depth > depth { end += 1 }
    return end
  }

  static func sameCodeBlock(_ first: Style, _ second: Style) -> Bool {
    first.code && second.code && first.depth == second.depth
      && first.codeBlockID == second.codeBlockID
  }

  /// Language written on a code block's header line, if the block has one.
  static func codeLanguage(_ header: Paragraph) -> String? {
    guard header.style.codeHeader else { return nil }
    let name = header.text.trimmingCharacters(in: .whitespaces)
    return name.isEmpty ? nil : name
  }

  var plainText: String { paragraphs.map(\.text).joined(separator: "\n") }

  init() { paragraphs = [Paragraph()] }

  func containsProse(_ value: String) -> Bool {
    paragraphs.contains {
      !$0.style.code
        && $0.runs.contains { !$0.decorations.contains(.code) && $0.text.contains(value) }
    }
  }

  mutating func replaceFirstInProse(_ original: String, with replacement: String) -> Bool {
    guard !original.isEmpty else { return false }
    var rows = paragraphs
    for p in rows.indices where !rows[p].style.code {
      for r in rows[p].runs.indices {
        let run = rows[p].runs[r]
        if !run.decorations.contains(.code), let range = run.text.range(of: original) {
          rows[p].runs[r].text.replaceSubrange(range, with: replacement)
          paragraphs = rows
          return true
        }
      }
    }
    return false
  }
}
