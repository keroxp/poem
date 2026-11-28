import Foundation

/// A note body is a sequence of lines. Each line has a depth and a kind and nothing else
/// structural: headings, list items, quotes and code blocks are how lines of a given depth
/// and kind are shown, not separate types.
///
/// - A text line at depth 0 shows as a heading; deeper text lines show as list items.
/// - Consecutive quote lines at one depth show as one quote.
/// - Consecutive code lines sharing a block ID show as one code block; the first may be
///   its language line.
struct NoteDocument: Codable, Equatable {
  enum Kind: String, Codable { case text, quote, code }

  struct Style: Codable, Equatable {
    var depth = 0
    var kind = Kind.text
    /// The number a numbered list item shows.
    var number: Int?
    /// Groups the lines of one code block.
    var codeBlockID: UUID?
    /// The first line of a code block, holding its hand-written language name.
    var codeHeader = false

    var isCode: Bool { kind == .code }
    var isQuote: Bool { kind == .quote }
    /// Quote and code lines group into blocks; text lines do not.
    var isBlock: Bool { kind != .text }
    /// Text lines at the root show as headings.
    var isHeading: Bool { depth == 0 && kind == .text }
  }

  enum Decoration: String, Codable, CaseIterable { case bold, italic, strike, code }

  enum LinkMode: String, Codable { case automatic, suppressed }

  struct Run: Codable, Equatable {
    var text: String
    var decorations: Set<Decoration> = []
    var link: String?
    var linkMode: LinkMode?
  }

  struct Line: Codable, Equatable {
    var style = Style()
    var runs: [Run] = []
    var text: String { runs.map(\.text).joined() }
  }

  // Stored as a tree: each line is a node whose children are the deeper lines below it.
  private struct Node: Codable, Equatable {
    var runs: [Run]
    var kind: Kind
    var number: Int?
    var codeBlockID: UUID?
    var codeHeader: Bool
    var children: [Node]
    /// Levels a line sits below its parent beyond the usual one.
    var extraIndent: Int?

    init(
      runs: [Run], kind: Kind, number: Int?, codeBlockID: UUID?, codeHeader: Bool,
      children: [Node], extraIndent: Int?
    ) {
      self.runs = runs
      self.kind = kind
      self.number = number
      self.codeBlockID = codeBlockID
      self.codeHeader = codeHeader
      self.children = children
      self.extraIndent = extraIndent
    }

    private enum Keys: String, CodingKey {
      case runs, kind, number, codeBlockID, codeHeader, children, extraIndent
      // Earlier notes stored the kind as flags.
      case code, quote
    }

    init(from decoder: Decoder) throws {
      let values = try decoder.container(keyedBy: Keys.self)
      runs = try values.decode([Run].self, forKey: .runs)
      if let kind = try values.decodeIfPresent(Kind.self, forKey: .kind) {
        self.kind = kind
      } else if try values.decodeIfPresent(Bool.self, forKey: .code) == true {
        kind = .code
      } else if try values.decodeIfPresent(Bool.self, forKey: .quote) == true {
        kind = .quote
      } else {
        kind = .text
      }
      number = try values.decodeIfPresent(Int.self, forKey: .number)
      codeBlockID = try values.decodeIfPresent(UUID.self, forKey: .codeBlockID)
      let header = try values.decodeIfPresent(Bool.self, forKey: .codeHeader) ?? false
      codeHeader = kind == .code && header
      children = try values.decodeIfPresent([Node].self, forKey: .children) ?? []
      extraIndent = try values.decodeIfPresent(Int.self, forKey: .extraIndent)
    }

    func encode(to encoder: Encoder) throws {
      var values = encoder.container(keyedBy: Keys.self)
      try values.encode(runs, forKey: .runs)
      if kind != .text { try values.encode(kind, forKey: .kind) }
      try values.encodeIfPresent(number, forKey: .number)
      try values.encodeIfPresent(codeBlockID, forKey: .codeBlockID)
      if codeHeader { try values.encode(true, forKey: .codeHeader) }
      try values.encode(children, forKey: .children)
      try values.encodeIfPresent(extraIndent, forKey: .extraIndent)
    }
  }

  private var roots: [Node] = []
  private enum Keys: CodingKey { case roots }

  var lines: [Line] {
    get {
      var result: [Line] = []
      func append(_ nodes: [Node], depth: Int) {
        for node in nodes {
          let level = depth + (node.extraIndent ?? 0)
          let style = Style(
            depth: level, kind: node.kind, number: node.number, codeBlockID: node.codeBlockID,
            codeHeader: node.kind == .code && node.codeHeader)
          result.append(Line(style: style, runs: node.runs))
          append(node.children, depth: level + 1)
        }
      }
      append(roots, depth: 0)
      return result.isEmpty ? [Line()] : result
    }
    set {
      let rows = newValue.isEmpty ? [Line()] : newValue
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
              runs: row.runs, kind: row.style.kind, number: row.style.number,
              codeBlockID: row.style.isCode ? row.style.codeBlockID : nil,
              codeHeader: row.style.isCode && row.style.codeHeader,
              children: siblings(parentDepth: level), extraIndent: extra > 0 ? extra : nil))
        }
        return nodes
      }
      roots = siblings(parentDepth: -1)
    }
  }

  init(from decoder: Decoder) throws {
    let values = try decoder.container(keyedBy: Keys.self)
    roots = try values.decode([Node].self, forKey: .roots)
    lines = lines
    if roots.isEmpty { lines = [Line()] }
  }

  func encode(to encoder: Encoder) throws {
    var values = encoder.container(keyedBy: Keys.self)
    try values.encode(roots, forKey: .roots)
  }

  /// The index after the line at `index` and every deeper line following it.
  func subtreeEnd(at index: Int) -> Int {
    let lines = lines
    let depth = lines[index].style.depth
    var end = index + 1
    while end < lines.count && lines[end].style.depth > depth { end += 1 }
    return end
  }

  static func sameCodeBlock(_ first: Style, _ second: Style) -> Bool {
    first.isCode && second.isCode && first.depth == second.depth
      && first.codeBlockID == second.codeBlockID
  }

  /// Whether two lines belong to the same quote or code block.
  static func sameBlock(_ first: Style, _ second: Style) -> Bool {
    sameCodeBlock(first, second) || (first.isQuote && second.isQuote && first.depth == second.depth)
  }

  /// Language written on a code block's header line, if the block has one.
  static func codeLanguage(_ header: Line) -> String? {
    guard header.style.codeHeader else { return nil }
    let name = header.text.trimmingCharacters(in: .whitespaces)
    return name.isEmpty ? nil : name
  }

  var plainText: String { lines.map(\.text).joined(separator: "\n") }

  init() { lines = [Line()] }

  func containsProse(_ value: String) -> Bool {
    lines.contains {
      !$0.style.isCode
        && $0.runs.contains { !$0.decorations.contains(.code) && $0.text.contains(value) }
    }
  }

  mutating func replaceFirstInProse(_ original: String, with replacement: String) -> Bool {
    guard !original.isEmpty else { return false }
    var rows = lines
    for p in rows.indices where !rows[p].style.isCode {
      for r in rows[p].runs.indices {
        let run = rows[p].runs[r]
        if !run.decorations.contains(.code), let range = run.text.range(of: original) {
          rows[p].runs[r].text.replaceSubrange(range, with: replacement)
          lines = rows
          return true
        }
      }
    }
    return false
  }
}
