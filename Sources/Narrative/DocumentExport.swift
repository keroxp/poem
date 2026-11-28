import Foundation

extension NoteDocument {
  var markdown: String {
    let paragraphs = paragraphs
    var lines = [String]()
    var sections: [Int] = []
    var index = 0
    while index < paragraphs.count {
      let paragraph = paragraphs[index]
      let depth = paragraph.style.depth
      while let last = sections.last, last >= depth { sections.removeLast() }
      if paragraph.style.code {
        var code = [String]()
        let language = Self.codeLanguage(paragraph)
        while index < paragraphs.count
          && Self.sameCodeBlock(paragraph.style, paragraphs[index].style)
        {
          if !paragraphs[index].style.codeHeader { code.append(paragraphs[index].text) }
          index += 1
        }
        let fence = String(
          repeating: "`", count: max(3, longestBackticks(code.joined(separator: "\n")) + 1))
        let indentation = max(0, depth - (sections.last ?? 0) - 1)
        let prefix = String(repeating: "  ", count: indentation)
        if let last = lines.last, !last.isEmpty { lines.append("") }
        lines += ([fence + (language ?? "")] + code + [fence]).map { prefix + $0 }
        lines.append("")
        continue
      }
      let text = paragraph.runs.map(exportRun).joined()
      let firstLine = lines.count
      if paragraph.style.heading {
        if let last = lines.last, !last.isEmpty { lines.append("") }
        lines.append("## " + text)
        lines.append("")
        sections.append(depth)
      } else if depth > 0 && !paragraph.style.quote {
        let indent = max(0, depth - (sections.last ?? 0) - 1)
        let marker = paragraph.style.number.map { "\($0). " } ?? "- "
        lines.append(String(repeating: "  ", count: indent) + marker + text)
      } else {
        lines.append(text)
      }
      if paragraph.style.quote {
        let continues = index + 1 < paragraphs.count && paragraphs[index + 1].style.quote
        for i in firstLine..<lines.count {
          lines[i] = lines[i].isEmpty ? ">" : "> " + lines[i] + (continues ? "  " : "")
        }
      }
      index += 1
    }
    return lines.joined(separator: "\n")
  }

  private func longestBackticks(_ text: String) -> Int {
    text.split(whereSeparator: { $0 != "`" }).map(\.count).max() ?? 0
  }

  private func exportRun(_ run: Run) -> String {
    var text = run.text
    if run.decorations.contains(.code) {
      let fence = String(repeating: "`", count: longestBackticks(text) + 1)
      let pad = text.hasPrefix("`") || text.hasSuffix("`") ? " " : ""
      text = fence + pad + text + pad + fence
    } else {
      text = text.reduce(into: "") { result, char in
        if #"\*_`[]#>~+-!.|<"#.contains(char) { result.append("\\") }
        result.append(char)
      }
    }
    if run.decorations.contains(.italic) { text = "*" + text + "*" }
    if run.decorations.contains(.bold) { text = "**" + text + "**" }
    if run.decorations.contains(.strike) { text = "~~" + text + "~~" }
    if let link = run.link {
      text = "[" + text + "](<" + link.replacingOccurrences(of: ">", with: "%3E") + ">)"
    }
    return text
  }

  var scrapbox: String {
    var previousCode: Style?
    return paragraphs.map { p in
      if p.style.code {
        let indent = String(repeating: " ", count: max(0, p.style.depth))
        let continued = previousCode.map { Self.sameCodeBlock($0, p.style) } ?? false
        previousCode = p.style
        if p.style.codeHeader {
          return indent + "code:" + (Self.codeLanguage(p) ?? "")
        }
        return (continued ? "" : indent + "code:\n") + indent + " " + p.text
      }
      previousCode = nil
      var line = p.runs.map { run in
        var value = run.text
        if let link = run.link {
          if let parts = URLComponents(string: link), parts.scheme == "narrative",
            let title = parts.queryItems?.first(where: { $0.name == "title" })?.value
          {
            value = "[" + title + "]"
          } else {
            value = "[" + value + " " + link + "]"
          }
        }
        if run.decorations.contains(.code) { value = "`" + value + "`" }
        var flags = ""
        if run.decorations.contains(.bold) { flags += "*" }
        if run.decorations.contains(.italic) { flags += "/" }
        if run.decorations.contains(.strike) { flags += "-" }
        return flags.isEmpty ? value : "[" + flags + " " + value + "]"
      }.joined()
      if p.style.heading {
        line = "[** " + line + "]"
      }
      if p.style.quote { line = "> " + line }
      return String(repeating: " ", count: max(0, p.style.depth)) + line
    }.joined(separator: "\n")
  }
}
