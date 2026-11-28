import Foundation

struct NoteDocument: Codable, Equatable {
  struct Style: Codable, Equatable {
    var heading = 0
    var depth = 0
    var number: Int?
    var code = false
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

  var paragraphs = [Paragraph()]
  var plainText: String { paragraphs.map(\.text).joined(separator: "\n") }

  init() {}
  init(legacy: LegacyDocument) {
    paragraphs = []
    var ended = false
    for block in legacy.blocks {
      var style = Style()
      switch block {
      case .heading(let level, _, _, _): style.heading = level
      case .listItem(let indent, let marker, _, _, _):
        style.depth = 1 + indent.reduce(0) { $0 + ($1 == "\t" ? 2 : 1) } / 2
        if case .ordered(let n, _) = marker { style.number = Int(n) }
      case .codeBlock(_, let body, let closing):
        style.code = true
        var lines = body.components(separatedBy: "\n")
        if lines.count > 1 && lines.last == "" { lines.removeLast() }
        paragraphs += lines.map { Paragraph(style: style, runs: [Run(text: $0)]) }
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
      paragraphs.append(Paragraph(style: style, runs: runs))
      ended = block.text.last?.isNewline == true
    }
    if paragraphs.isEmpty || ended { paragraphs.append(Paragraph()) }
  }

  func containsProse(_ value: String) -> Bool {
    paragraphs.contains {
      !$0.style.code
        && $0.runs.contains { !$0.decorations.contains(.code) && $0.text.contains(value) }
    }
  }

  mutating func replaceFirstInProse(_ original: String, with replacement: String) -> Bool {
    guard !original.isEmpty else { return false }
    for p in paragraphs.indices where !paragraphs[p].style.code {
      for r in paragraphs[p].runs.indices {
        let run = paragraphs[p].runs[r]
        if !run.decorations.contains(.code), let range = run.text.range(of: original) {
          paragraphs[p].runs[r].text.replaceSubrange(range, with: replacement)
          return true
        }
      }
    }
    return false
  }
}
