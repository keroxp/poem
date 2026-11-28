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
  var error: String? { operationError ?? saveError ?? loadError }
  private var loadError: String?
  private var saveError: String?
  private var operationError: String?
  private let library: URL
  private var canSave = false
  private var unsaved = Set<UUID>()
  private let trashItem: (URL) throws -> URL

  init(
    directory: URL = AppBuild.notesDirectory,
    trashItem: @escaping (URL) throws -> URL = { url in
      var destination: NSURL?
      try FileManager.default.trashItem(at: url, resultingItemURL: &destination)
      guard let destination else { throw CocoaError(.fileWriteUnknown) }
      return destination as URL
    }
  ) {
    self.trashItem = trashItem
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

  /// Sidebar operations commit to disk before changing the list or registering history.
  @discardableResult
  func rename(_ id: UUID, to title: String, undoManager: UndoManager?) -> Bool {
    guard canSave, let index = notes.firstIndex(where: { $0.id == id }) else { return false }
    let previous = notes[index]
    guard previous.title != title else { return true }
    var renamed = previous
    renamed.title = title
    renamed.modified = .now
    do {
      try NarrativeNoteFile.write(renamed, to: library)
      notes[index] = renamed
      unsaved.remove(id)
      saveError = unsaved.isEmpty ? nil : saveError
      operationError = nil
      undoManager?.registerUndo(withTarget: self) { [weak undoManager] store in
        store.rename(id, to: previous.title, undoManager: undoManager)
      }
      undoManager?.setActionName("名前の変更")
      return true
    } catch {
      operationError = "名前を変更できませんでした。保存先のファイルを確認してください。"
      return false
    }
  }

  @discardableResult
  func trash(_ id: UUID, undoManager: UndoManager?) -> Bool {
    guard canSave, let index = notes.firstIndex(where: { $0.id == id }) else { return false }
    let note = notes[index]
    do {
      // A failed autosave must never cause the latest edits to be left out of the trash.
      if unsaved.contains(id) { try NarrativeNoteFile.write(note, to: library) }
      let url = library.appending(path: NarrativeNoteFile.filename(for: id))
      let trashedURL = try trashItem(url)
      notes.remove(at: index)
      unsaved.remove(id)
      saveError = unsaved.isEmpty ? nil : saveError
      operationError = nil
      undoManager?.registerUndo(withTarget: self) { [weak undoManager] store in
        store.restore(note, at: index, from: trashedURL, undoManager: undoManager)
      }
      undoManager?.setActionName("ゴミ箱に入れる")
      return true
    } catch {
      operationError = "メモをゴミ箱に移動できませんでした。ファイルは削除していません。"
      return false
    }
  }

  private func restore(_ note: Note, at index: Int, from url: URL, undoManager: UndoManager?) {
    do {
      guard !notes.contains(where: { $0.id == note.id }) else {
        throw CocoaError(.fileWriteFileExists)
      }
      // moveItem refuses to overwrite an existing file, including one created externally.
      try FileManager.default.moveItem(
        at: url, to: library.appending(path: NarrativeNoteFile.filename(for: note.id)))
      notes.insert(note, at: min(index, notes.count))
      operationError = nil
      undoManager?.registerUndo(withTarget: self) { [weak undoManager] store in
        store.trash(note.id, undoManager: undoManager)
      }
      undoManager?.setActionName("ゴミ箱に入れる")
    } catch {
      operationError = "メモを復元できませんでした。ゴミ箱と保存先のファイルを確認してください。"
    }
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
