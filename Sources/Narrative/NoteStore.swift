import Foundation
import Observation

struct Note: Codable, Identifiable {
  let id: UUID
  var title: String
  var document: NoteDocument
  var modified: Date

  init(title: String, document: NoteDocument = NoteDocument()) {
    id = UUID()
    self.title = title
    self.document = document
    modified = .now
  }

  private enum CodingKeys: String, CodingKey {
    case id, title, content, document, modified, body, bodyFormat
  }

  init(from decoder: any Decoder) throws {
    let values = try decoder.container(keyedBy: CodingKeys.self)
    id = try values.decode(UUID.self, forKey: .id)
    title = try values.decode(String.self, forKey: .title)
    modified = try values.decode(Date.self, forKey: .modified)
    if values.contains(.content) {
      document = try values.decode(NoteDocument.self, forKey: .content)
    } else if values.contains(.document) {
      document = NoteDocument(legacy: try values.decode(LegacyDocument.self, forKey: .document))
    } else {
      let body = try values.decode(String.self, forKey: .body)
      let format = try values.decodeIfPresent(String.self, forKey: .bodyFormat)
      document = NoteDocument(
        legacy: LegacyDocument(markdown: format == nil ? Scrapbox.toMarkdown(body) : body))
    }
  }

  func encode(to encoder: any Encoder) throws {
    var values = encoder.container(keyedBy: CodingKeys.self)
    try values.encode(id, forKey: .id)
    try values.encode(title, forKey: .title)
    try values.encode(document, forKey: .content)
    try values.encode(modified, forKey: .modified)
  }

  var displayTitle: String {
    title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "無題のメモ" : title
  }

  var scrapboxSource: String {
    let source = document.scrapbox
    return displayTitle + (source.isEmpty ? "" : "\n" + source)
  }
}

@MainActor @Observable
final class NoteStore {
  private(set) var notes: [Note] = []
  private(set) var error: String?
  private let file: URL

  init(
    directory: URL = URL.applicationSupportDirectory.appending(
      path: "Narrative", directoryHint: .isDirectory)
  ) {
    file = directory.appending(path: "notes.json")
    do {
      notes = try JSONDecoder().decode([Note].self, from: Data(contentsOf: file))
    } catch let failure as CocoaError where failure.code == .fileReadNoSuchFile {
      var sample = NoteDocument()
      sample.paragraphs = [
        .init(runs: [.init(text: "今朝は川沿いを歩いた。帰り道にコーヒを買った。")]),
        .init(style: .init(heading: true), runs: [.init(text: "あとで書き足すこと")]),
        .init(style: .init(depth: 1), runs: [.init(text: "川沿いで見つけた小さな店")]),
      ]
      notes = [Note(title: "朝の散歩", document: sample), Note(title: "記事の種"), Note(title: "読書メモ")]
      save()
    } catch {
      self.error = "メモを開けませんでした。保存先のファイルを確認してから、アプリを再起動してください。"
      canSave = false
    }
  }

  private var canSave = true

  func create() -> UUID? {
    guard canSave else { return nil }
    let note = Note(title: "")
    notes.insert(note, at: 0)
    save()
    return note.id
  }

  func edit(_ id: UUID, title: String? = nil, document: NoteDocument? = nil) {
    guard let index = notes.firstIndex(where: { $0.id == id }) else { return }
    if let title { notes[index].title = title }
    if let document { notes[index].document = document }
    notes[index].modified = .now
    save()
  }

  func applyCorrection(
    to id: UUID, expectedDocument: NoteDocument, original: String, replacement: String
  ) -> Bool {
    guard notes.first(where: { $0.id == id })?.document == expectedDocument else { return false }
    var updated = expectedDocument
    guard updated.replaceFirstInProse(original, with: replacement) else { return false }
    edit(id, document: updated)
    return true
  }

  func save() {
    guard canSave else { return }
    do {
      try FileManager.default.createDirectory(
        at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
      try JSONEncoder().encode(notes).write(to: file, options: .atomic)
      error = nil
    } catch {
      self.error = "メモを保存できませんでした。"
    }
  }
}
