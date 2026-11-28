import Foundation

struct LegacyDocument: Codable, Equatable {
  var blocks: [Block] = []

  enum Block: Codable, Equatable {
    case paragraph([Inline], ending: String)
    case heading(level: Int, spacing: String, content: [Inline], ending: String)
    case listItem(
      indentation: String, marker: ListMarker, spacing: String, content: [Inline], ending: String)
    case codeBlock(opening: String, content: String, closing: String?)

    var inlines: [Inline]? {
      switch self {
      case .paragraph(let content, _), .heading(_, _, let content, _),
        .listItem(_, _, _, let content, _):
        content
      case .codeBlock: nil
      }
    }

    var text: String {
      switch self {
      case .paragraph(let content, let ending), .heading(_, _, let content, let ending),
        .listItem(_, _, _, let content, let ending):
        content.map(\.text).joined() + ending
      case .codeBlock(_, let content, _):
        content
      }
    }

  }

  enum ListMarker: Codable, Equatable {
    case bullet(String)
    case ordered(number: String, separator: String)
  }

  enum Emphasis: String, Codable, Equatable {
    case bold, italic, boldItalic, strikethrough

    var delimiter: String {
      switch self {
      case .bold: "**"
      case .italic: "*"
      case .boldItalic: "***"
      case .strikethrough: "~~"
      }
    }

    init(delimiter: String) {
      switch delimiter {
      case "**", "__": self = .bold
      case "***", "___": self = .boldItalic
      case "~~": self = .strikethrough
      default: self = .italic
      }
    }
  }

  enum Inline: Codable, Equatable {
    case text(String)
    case emphasis(Emphasis, text: String, alternateDelimiter: String?)
    case code(String)
    case link(label: String, destination: String, bracketedDestination: Bool)

    var text: String {
      switch self {
      case .text(let value), .emphasis(_, let value, _), .code(let value), .link(let value, _, _):
        value
      }
    }

  }
}
