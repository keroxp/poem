import Foundation

enum Markdown {
  struct Mark {
    let body: NSRange
    var hidden: [NSRange] = []
    var style = ""
    var link: URL?
  }

  struct ListPrefix {
    let depth: Int
    let marker: NSRange
    let contentStart: Int
    let continuation: String
  }

  private static let heading = try! NSRegularExpression(pattern: #"^(#{1,6})[ \t]+"#)
  private static let list = try! NSRegularExpression(
    pattern: #"^([ \t]*)([-+*]|[0-9]+[.)])([ \t]+)"#)
  private static let inline = try! NSRegularExpression(
    pattern:
      #"(?<!\\)(?:`([^`\r\n]+)`|\[((?:\\.|[^\]\r\n])+)\]\((<[^>\r\n]+>|[^\s)]+)\)|(\*\*\*|___|\*\*|__|~~|\*|_)(?=\S)(.+?)(?<=\S)\4(?![*_]))"#
  )

  static func headingPrefix(_ line: String) -> (level: Int, length: Int)? {
    guard
      let match = heading.firstMatch(
        in: line, range: NSRange(location: 0, length: line.utf16.count))
    else { return nil }
    return (match.range(at: 1).length, match.range.length)
  }

  static func listPrefix(_ line: String) -> ListPrefix? {
    guard
      let match = list.firstMatch(in: line, range: NSRange(location: 0, length: line.utf16.count))
    else { return nil }
    let string = line as NSString
    let marker = match.range(at: 2)
    let symbol = string.substring(with: marker)
    let indent = string.substring(with: match.range(at: 1))
    let continued: String
    if let number = Int(symbol.dropLast()), number < Int.max, let separator = symbol.last {
      continued = indent + String(number + 1) + String(separator) + " "
    } else {
      continued = string.substring(with: match.range)
    }
    return ListPrefix(
      depth: indent.utf16.count, marker: marker,
      contentStart: NSMaxRange(match.range), continuation: continued)
  }

  static func marks(in text: NSString, range: NSRange) -> [Mark] {
    let string = text.substring(with: range)
    return inline.matches(in: string, range: NSRange(location: 0, length: range.length)).compactMap
    { match in
      let body: NSRange
      let style: String
      let url: URL?
      if match.range(at: 1).location != NSNotFound {
        body = match.range(at: 1)
        style = "`"
        url = nil
      } else if match.range(at: 2).location != NSNotFound {
        body = match.range(at: 2)
        style = ""
        url = URL(
          string: (string as NSString).substring(with: match.range(at: 3)).trimmingCharacters(
            in: CharacterSet(charactersIn: "<>")))
      } else {
        body = match.range(at: 5)
        style = (string as NSString).substring(with: match.range(at: 4))
        url = nil
      }
      return Mark(
        body: NSRange(location: range.location + body.location, length: body.length),
        hidden: [
          NSRange(
            location: range.location + match.range.location,
            length: body.location - match.range.location),
          NSRange(
            location: range.location + NSMaxRange(body),
            length: NSMaxRange(match.range) - NSMaxRange(body)),
        ], style: style, link: url)
    }
  }

}
