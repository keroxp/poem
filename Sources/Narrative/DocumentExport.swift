import Foundation

extension NoteDocument {
  var markdown: String {
    let rows = lines
    var output = [String]()
    var sections: [Int] = []
    var index = 0
    while index < rows.count {
      let row = rows[index]
      let depth = row.style.depth
      while let last = sections.last, last >= depth { sections.removeLast() }
      if row.style.isCode {
        var code = [String]()
        let language = Self.codeLanguage(row)
        while index < rows.count
          && Self.sameCodeBlock(row.style, rows[index].style)
        {
          if !rows[index].style.codeHeader { code.append(rows[index].text) }
          index += 1
        }
        let fence = String(
          repeating: "`", count: max(3, longestBackticks(code.joined(separator: "\n")) + 1))
        let indentation = max(0, depth - (sections.last ?? 0) - 1)
        let prefix = String(repeating: "  ", count: indentation)
        if let last = output.last, !last.isEmpty { output.append("") }
        output += ([fence + (language ?? "")] + code + [fence]).map { prefix + $0 }
        output.append("")
        continue
      }
      let text = row.runs.map(exportRun).joined()
      let firstLine = output.count
      if row.style.isHeading && !text.isEmpty {
        if let last = output.last, !last.isEmpty { output.append("") }
        output.append("## " + text)
        output.append("")
        sections.append(depth)
      } else if depth > 0 && !row.style.isQuote {
        let indent = max(0, depth - (sections.last ?? 0) - 1)
        let marker = row.style.number.map { "\($0). " } ?? "- "
        output.append(String(repeating: "  ", count: indent) + marker + text)
      } else {
        output.append(text)
      }
      if row.style.isQuote {
        let continues = index + 1 < rows.count && rows[index + 1].style.isQuote
        for i in firstLine..<output.count {
          output[i] = output[i].isEmpty ? ">" : "> " + output[i] + (continues ? "  " : "")
        }
      }
      index += 1
    }
    return output.joined(separator: "\n")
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
    return lines.map { p in
      if p.style.isCode {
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
      if p.style.isHeading && !line.isEmpty {
        line = "[** " + line + "]"
      }
      if p.style.isQuote { line = "> " + line }
      return String(repeating: " ", count: max(0, p.style.depth)) + line
    }.joined(separator: "\n")
  }
}
