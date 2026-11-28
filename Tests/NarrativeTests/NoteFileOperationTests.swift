import Foundation
import Testing

@testable import Narrative

@MainActor
struct NoteFileOperationTests {
  private func perform(_ manager: UndoManager, _ action: () -> Void) {
    manager.beginUndoGrouping()
    action()
    manager.endUndoGrouping()
  }

  @Test func renameSupportsUndoRedoAndKeepsBodyEdits() throws {
    let directory = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = NoteStore(directory: directory)
    let original = try #require(store.notes.first)
    let manager = UndoManager()
    manager.groupsByEvent = false
    perform(manager) {
      #expect(store.rename(original.id, to: "新しい名前", undoManager: manager))
    }
    #expect(NoteStore(directory: directory).notes.first { $0.id == original.id }?.title == "新しい名前")
    var document = original.document
    document.lines = [.init(runs: [.init(text: "Later edit")])]
    store.edit(original.id, document: document)
    manager.undo()
    #expect(store.notes.first { $0.id == original.id }?.title == original.title)
    #expect(store.notes.first { $0.id == original.id }?.document == document)
    manager.redo()
    #expect(store.notes.first { $0.id == original.id }?.title == "新しい名前")
    #expect(
      NoteStore(directory: directory).notes.first { $0.id == original.id }?.document == document)
  }

  @Test func trashRestoresExactFileAndCanBeRedone() throws {
    let directory = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let trash = directory.appending(path: "TestTrash")
    let store = NoteStore(directory: directory) { url in
      try FileManager.default.createDirectory(at: trash, withIntermediateDirectories: true)
      let destination = trash.appending(path: UUID().uuidString)
      try FileManager.default.moveItem(at: url, to: destination)
      return destination
    }
    let original = try #require(store.notes.first)
    let file = directory.appending(path: "Notes").appending(
      path: NarrativeNoteFile.filename(for: original.id))
    let contents = try Data(contentsOf: file)
    let manager = UndoManager()
    manager.groupsByEvent = false
    perform(manager) { #expect(store.trash(original.id, undoManager: manager)) }
    #expect(!FileManager.default.fileExists(atPath: file.path))
    #expect(!store.notes.contains { $0.id == original.id })
    #expect(!NoteStore(directory: directory).notes.contains { $0.id == original.id })
    #expect(try FileManager.default.contentsOfDirectory(atPath: trash.path).count == 1)
    manager.undo()
    #expect(try Data(contentsOf: file) == contents)
    #expect(store.notes.first?.id == original.id)
    #expect(store.notes.first?.modified == original.modified)
    #expect(try FileManager.default.contentsOfDirectory(atPath: trash.path).isEmpty)
    manager.redo()
    #expect(!FileManager.default.fileExists(atPath: file.path))
    manager.undo()
    #expect(try Data(contentsOf: file) == contents)
  }

  @Test func failedTrashKeepsNoteAndDoesNotRegisterUndo() throws {
    let directory = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = NoteStore(directory: directory) { _ in throw CocoaError(.fileWriteNoPermission) }
    let original = try #require(store.notes.first)
    let manager = UndoManager()
    manager.groupsByEvent = false
    #expect(!store.trash(original.id, undoManager: manager))
    #expect(store.notes.first?.id == original.id)
    #expect(store.error != nil)
    #expect(!manager.canUndo)
    #expect(NoteStore(directory: directory).notes.contains { $0.id == original.id })
  }

  @Test func trashIncludesEditsFromFailedAutosave() throws {
    let directory = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let trashedFile = directory.appending(path: "TrashedNote")
    let store = NoteStore(directory: directory) { url in
      try FileManager.default.moveItem(at: url, to: trashedFile)
      return trashedFile
    }
    let original = try #require(store.notes.first)
    let library = directory.appending(path: "Notes")
    let backup = directory.appending(path: "Backup")
    try FileManager.default.moveItem(at: library, to: backup)
    var document = NoteDocument()
    document.lines = [.init(runs: [.init(text: "Unsaved body")])]
    store.edit(original.id, title: "Unsaved title", document: document)
    #expect(store.hasUnsavedNotes)
    // While saving is unavailable, trash must also fail and keep the in-memory edits.
    #expect(!store.trash(original.id, undoManager: nil))
    #expect(store.notes.first?.document == document)
    try FileManager.default.moveItem(at: backup, to: library)
    let manager = UndoManager()
    manager.groupsByEvent = false
    perform(manager) { #expect(store.trash(original.id, undoManager: manager)) }
    let saved = try JSONDecoder().decode(
      NarrativeNoteFile.self, from: Data(contentsOf: trashedFile))
    #expect(saved.note.title == "Unsaved title")
    #expect(saved.note.document == document)
    #expect(!store.hasUnsavedNotes)
    #expect(store.error == nil)
    manager.undo()
    let reopened = NoteStore(directory: directory).notes.first { $0.id == original.id }
    #expect(reopened?.title == "Unsaved title")
    #expect(reopened?.document == document)
  }

  @Test func failedRenameKeepsTitleAndDoesNotRegisterUndo() throws {
    let directory = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = NoteStore(directory: directory)
    let original = try #require(store.notes.first)
    let library = directory.appending(path: "Notes")
    try FileManager.default.moveItem(at: library, to: directory.appending(path: "Backup"))
    try Data().write(to: library)
    let manager = UndoManager()
    manager.groupsByEvent = false
    #expect(!store.rename(original.id, to: "Failure", undoManager: manager))
    #expect(store.notes.first?.title == original.title)
    #expect(store.error != nil)
    #expect(!manager.canUndo)
  }

  @Test func restoreDoesNotOverwriteConflictingFile() throws {
    let directory = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let trashedFile = directory.appending(path: "TrashedNote")
    let store = NoteStore(directory: directory) { url in
      try FileManager.default.moveItem(at: url, to: trashedFile)
      return trashedFile
    }
    let original = try #require(store.notes.first)
    let file = directory.appending(path: "Notes").appending(
      path: NarrativeNoteFile.filename(for: original.id))
    let manager = UndoManager()
    manager.groupsByEvent = false
    perform(manager) { #expect(store.trash(original.id, undoManager: manager)) }
    let conflict = Data("External file".utf8)
    try conflict.write(to: file)
    manager.undo()
    #expect(try Data(contentsOf: file) == conflict)
    #expect(FileManager.default.fileExists(atPath: trashedFile.path))
    #expect(!store.notes.contains { $0.id == original.id })
    #expect(store.error != nil)
  }
}
