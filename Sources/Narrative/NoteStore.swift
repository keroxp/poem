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

  private enum CodingKeys: String, CodingKey { case id, title, content, modified }

  init(from decoder: any Decoder) throws {
    let values = try decoder.container(keyedBy: CodingKeys.self)
    id = try values.decode(UUID.self, forKey: .id)
    title = try values.decode(String.self, forKey: .title)
    document = try values.decode(NoteDocument.self, forKey: .content)
    modified = try values.decode(Date.self, forKey: .modified)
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
  var error: String? { saveError ?? loadError }
  private var loadError: String?
  private var saveError: String?
  private let library: URL
  private var canSave = false
  private var unsaved = Set<UUID>()

  init(
    directory: URL = URL.applicationSupportDirectory.appending(
      path: "Narrative", directoryHint: .isDirectory)
  ) {
    library = directory.appending(path: "Notes", directoryHint: .isDirectory)
    do {
      let files: [URL]
      do {
        files = try FileManager.default.contentsOfDirectory(
          at: library, includingPropertiesForKeys: nil, options: .skipsHiddenFiles)
      } catch let failure as CocoaError where failure.code == .fileReadNoSuchFile {
        notes = try Self.initialNotes(in: directory)
        try installLibrary(in: directory)
        canSave = true
        return
      }

      for file in files where file.pathExtension == NarrativeNoteFile.fileExtension {
        do {
          let note = try JSONDecoder().decode(NarrativeNoteFile.self, from: Data(contentsOf: file))
            .note
          guard file.lastPathComponent == NarrativeNoteFile.filename(for: note.id) else {
            throw CocoaError(.fileReadCorruptFile)
          }
          notes.append(note)
        } catch {
          loadError = "一部のメモを開けませんでした。保存先のファイルを確認してください。"
        }
      }
      canSave = true
    } catch {
      notes = []
      loadError = "メモを開けませんでした。保存先のファイルを確認してから、アプリを再起動してください。"
    }
  }

  private static func initialNotes(in directory: URL) throws -> [Note] {
    let legacy = directory.appending(path: "notes.json")
    do {
      return try JSONDecoder().decode([Note].self, from: Data(contentsOf: legacy))
    } catch let failure as CocoaError where failure.code == .fileReadNoSuchFile {
      var sample = NoteDocument()
      sample.lines = [
        .init(runs: [.init(text: "今朝は川沿いを歩いた。帰り道にコーヒを買った。")]),
        .init(runs: [.init(text: "あとで書き足すこと")]),
        .init(style: .init(depth: 1), runs: [.init(text: "川沿いで見つけた小さな店")]),
      ]
      return [Note(title: "朝の散歩", document: sample), Note(title: "記事の種"), Note(title: "読書メモ")]
    }
  }

  /// Publish the library only after every note has been written. A failed migration can retry
  /// from the untouched legacy file on the next launch.
  private func installLibrary(in directory: URL) throws {
    let manager = FileManager.default
    let staging = directory.appending(
      path: ".notes-" + UUID().uuidString, directoryHint: .isDirectory)
    try manager.createDirectory(at: staging, withIntermediateDirectories: true)
    defer { try? manager.removeItem(at: staging) }
    var ids = Set<UUID>()
    for note in notes {
      guard ids.insert(note.id).inserted else { throw CocoaError(.fileReadCorruptFile) }
      try NarrativeNoteFile.write(note, to: staging)
    }
    try manager.moveItem(at: staging, to: library)
  }

  func create() -> UUID? {
    guard canSave else { return nil }
    let note = Note(title: "")
    notes.insert(note, at: 0)
    persist(note)
    return note.id
  }

  func edit(_ id: UUID, title: String? = nil, document: NoteDocument? = nil) {
    guard canSave, let index = notes.firstIndex(where: { $0.id == id }) else { return }
    if let title { notes[index].title = title }
    if let document { notes[index].document = document }
    notes[index].modified = .now
    persist(notes[index])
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

  var hasUnsavedNotes: Bool { !unsaved.isEmpty }

  func save() {
    for note in notes where unsaved.contains(note.id) {
      persist(note)
    }
  }

  private func persist(_ note: Note) {
    do {
      try NarrativeNoteFile.write(note, to: library)
      unsaved.remove(note.id)
    } catch {
      unsaved.insert(note.id)
    }
    saveError = unsaved.isEmpty ? nil : "メモを保存できませんでした。"
  }
}
