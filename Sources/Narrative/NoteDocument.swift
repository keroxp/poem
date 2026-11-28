import Foundation

@propertyWrapper
struct HeadingFlag: Codable, Equatable {
  var wrappedValue: Bool

  init(wrappedValue: Bool) { self.wrappedValue = wrappedValue }

  init(from decoder: Decoder) throws {
    let value = try decoder.singleValueContainer()
    if let enabled = try? value.decode(Bool.self) {
      wrappedValue = enabled
    } else {
      wrappedValue = try value.decode(Int.self) > 0
    }
  }

  func encode(to encoder: Encoder) throws {
    var value = encoder.singleValueContainer()
    try value.encode(wrappedValue)
  }
}

struct NoteDocument: Codable, Equatable {
  struct Style: Codable, Equatable {
    @HeadingFlag var heading = false
    var depth = 0
    var number: Int?
    var code = false
    var codeBlockID: UUID?
  }

  enum Decoration: String, Codable, CaseIterable { case bold, italic, strike, code }

  struct Run: Codable, Equatable {
    var text: String
    var decorations: Set<Decoration> = []
    var link: String?
  }

  struct Paragraph: Codable, Equatable {
    var style = Style()
    var runs: [Run] = []
    var text: String { runs.map(\.text).joined() }
  }

  // AppKit exposes a linear text buffer. The document owns an ordered tree.
  private struct Node: Codable, Equatable {
    var runs: [Run]
    @HeadingFlag var heading: Bool
    var number: Int?
    var code: Bool
    var codeBlockID: UUID?
    var children: [Node]
    var extraIndent: Int?
  }

  private var roots: [Node] = []
  private enum Keys: CodingKey { case roots, paragraphs }

  var paragraphs: [Paragraph] {
    get {
      var result: [Paragraph] = []
      func append(_ nodes: [Node], depth: Int) {
        for node in nodes {
          let level = depth + (node.extraIndent ?? 0)
          let style = Style(
            heading: level == 0 && node.heading, depth: level, number: node.number,
            code: node.code, codeBlockID: node.codeBlockID)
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
              extraIndent: extra > 0 ? extra : nil))
        }
        return nodes
      }
      roots = siblings(parentDepth: -1)
    }
  }

  init(from decoder: Decoder) throws {
    let values = try decoder.container(keyedBy: Keys.self)
    if values.contains(.roots) {
      roots = try values.decode([Node].self, forKey: .roots)
      paragraphs = paragraphs
    } else {
      paragraphs = try values.decode([Paragraph].self, forKey: .paragraphs)
    }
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

  var plainText: String { paragraphs.map(\.text).joined(separator: "\n") }

  init() { paragraphs = [Paragraph()] }
  init(legacy: LegacyDocument) {
    var rows: [Paragraph] = []
    var ended = false
    for block in legacy.blocks {
      var style = Style()
      switch block {
      case .heading: style.heading = true
      case .listItem(let indent, let marker, _, _, _):
        style.depth = 1 + indent.reduce(0) { $0 + ($1 == "\t" ? 2 : 1) } / 2
        if case .ordered(let n, _) = marker { style.number = Int(n) }
      case .codeBlock(_, let body, let closing):
        style.code = true
        var lines = body.components(separatedBy: "\n")
        if lines.count > 1 && lines.last == "" { lines.removeLast() }
        rows += lines.map { Paragraph(style: style, runs: [Run(text: $0)]) }
        ended = (closing ?? body).last?.isNewline == true
        continue
      case .paragraph: break
      }
      let runs = (block.inlines ?? []).map { inline -> Run in
        var run = Run(text: inline.text)
        switch inline {
        case .text: break
        case .code: run.decorations = [.code]
        case .link(_, let url, _): run.link = url
        case .emphasis(let emphasis, _, _):
          switch emphasis {
          case .bold: run.decorations = [.bold]
          case .italic: run.decorations = [.italic]
          case .boldItalic: run.decorations = [.bold, .italic]
          case .strikethrough: run.decorations = [.strike]
          }
        }
        return run
      }
      rows.append(Paragraph(style: style, runs: runs))
      ended = block.text.last?.isNewline == true
    }
    if ended { rows.append(Paragraph()) }
    paragraphs = rows
  }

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
