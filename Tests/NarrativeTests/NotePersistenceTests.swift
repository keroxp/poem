import Foundation
import Testing

@testable import Narrative

@MainActor
struct NotePersistenceTests {
  private let current = #"""
    [{"id":"00000000-0000-0000-0000-000000000001","title":"Saved note","modified":0,"content":{"roots":[
      {"runs":[{"text":"Heading","decorations":[]}],"children":[
        {"runs":[{"text":"Link","decorations":["bold"],"link":"https://example.com"}],"children":[]}
      ]},
      {"kind":"quote","runs":[{"text":"Quote","decorations":[]}],"children":[]},
      {"kind":"code","codeHeader":true,"codeBlockID":"00000000-0000-0000-0000-000000000002","runs":[{"text":"swift","decorations":[]}],"children":[]},
      {"kind":"code","codeBlockID":"00000000-0000-0000-0000-000000000002","runs":[{"text":"let x = 1","decorations":[]}],"children":[]}
    ]}}]
    """#

  @Test func opensNewSchemaWithoutRewritingSavedFile() throws {
    let directory = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: directory) }
    let file = directory.appending(path: "notes.json")
    let original = Data(current.utf8)
    try original.write(to: file)
    let store = NoteStore(directory: directory)
    #expect(store.error == nil)
    #expect(store.notes.count == 1)
    let note = try #require(store.notes.first)
    #expect(note.title == "Saved note")
    let rows = note.document.lines
    #expect(rows.map(\.text) == ["Heading", "Link", "Quote", "swift", "let x = 1"])
    #expect(rows[1].style.depth == 1)
    #expect(rows[1].runs[0].decorations == [.bold])
    #expect(rows[1].runs[0].link == "https://example.com")
    #expect(rows[2].style.isQuote)
    // A saved language line is kept as an ordinary code line.
    #expect(rows[3].style.isCode)
    #expect(NoteDocument.sameCodeBlock(rows[3].style, rows[4].style))
    #expect(try Data(contentsOf: file) == original)
    let migrated = directory.appending(path: "Notes")
      .appending(path: NarrativeNoteFile.filename(for: note.id))
    let stored = try JSONDecoder().decode(NarrativeNoteFile.self, from: Data(contentsOf: migrated))
    #expect(stored.note.id == note.id)
    #expect(stored.note.modified == note.modified)
    let reopened = NoteStore(directory: directory)
    #expect(reopened.error == nil)
    #expect(reopened.notes.first?.document == note.document)
  }

  @Test func editingOneNoteLeavesOtherFilesAlone() throws {
    let directory = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = NoteStore(directory: directory)
    let first = try #require(store.notes.first)
    let second = try #require(store.notes.dropFirst().first)
    let library = directory.appending(path: "Notes")
    let firstFile = library.appending(path: NarrativeNoteFile.filename(for: first.id))
    let secondFile = library.appending(path: NarrativeNoteFile.filename(for: second.id))
    // A distinctive suffix detects a rewrite even if the decoded content stays the same.
    var untouched = try Data(contentsOf: secondFile)
    untouched.append(0x0A)
    try untouched.write(to: secondFile)
    store.edit(first.id, title: "Renamed")
    #expect(try Data(contentsOf: secondFile) == untouched)
    let saved = try JSONDecoder().decode(NarrativeNoteFile.self, from: Data(contentsOf: firstFile))
    #expect(saved.note.title == "Renamed")
    #expect(saved.note.id == first.id)

    let corrupt = Data("broken".utf8)
    try corrupt.write(to: secondFile)
    let reopened = NoteStore(directory: directory)
    #expect(reopened.error != nil)
    #expect(reopened.notes.count == store.notes.count - 1)
    reopened.edit(first.id, title: "Still editable")
    #expect(try Data(contentsOf: secondFile) == corrupt)
    #expect(reopened.error != nil)
  }

  @Test func oldFlagsStillRoundTripAndNewKindsAreWritten() throws {
    let old =
      #"{"roots":[{"runs":[{"text":"Old heading","decorations":[]}],"heading":true,"code":false,"children":[]},{"runs":[{"text":"Old quote","decorations":[]}],"heading":false,"code":false,"quote":true,"children":[]}]}"#
    let document = try JSONDecoder().decode(NoteDocument.self, from: Data(old.utf8))
    #expect(document.lines[0].style.isHeading)
    #expect(document.lines[1].style.isQuote)
    let saved = try JSONEncoder().encode(document)
    #expect(try JSONDecoder().decode(NoteDocument.self, from: saved) == document)
    let json = try #require(JSONSerialization.jsonObject(with: saved) as? [String: Any])
    let roots = try #require(json["roots"] as? [[String: Any]])
    #expect(roots[0]["kind"] == nil)
    #expect(roots[1]["kind"] as? String == "quote")
  }
}
