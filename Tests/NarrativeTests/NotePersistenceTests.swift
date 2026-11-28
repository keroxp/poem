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
    let rows = note.document.paragraphs
    #expect(rows.map(\.text) == ["Heading", "Link", "Quote", "swift", "let x = 1"])
    #expect(rows[1].style.depth == 1)
    #expect(rows[1].runs[0].decorations == [.bold])
    #expect(rows[1].runs[0].link == "https://example.com")
    #expect(rows[2].style.quote)
    #expect(rows[3].style.code && rows[3].style.codeHeader)
    #expect(NoteDocument.sameCodeBlock(rows[3].style, rows[4].style))
    #expect(try Data(contentsOf: file) == original)
    store.save()
    let reopened = NoteStore(directory: directory)
    #expect(reopened.error == nil)
    #expect(reopened.notes.first?.document == note.document)
  }

  @Test func oldFlagsStillRoundTripAndNewKindsAreWritten() throws {
    let old =
      #"{"roots":[{"runs":[{"text":"Old heading","decorations":[]}],"heading":true,"code":false,"children":[]},{"runs":[{"text":"Old quote","decorations":[]}],"heading":false,"code":false,"quote":true,"children":[]}]}"#
    let document = try JSONDecoder().decode(NoteDocument.self, from: Data(old.utf8))
    #expect(document.paragraphs[0].style.heading)
    #expect(document.paragraphs[1].style.quote)
    let saved = try JSONEncoder().encode(document)
    #expect(try JSONDecoder().decode(NoteDocument.self, from: saved) == document)
    let json = try #require(JSONSerialization.jsonObject(with: saved) as? [String: Any])
    let roots = try #require(json["roots"] as? [[String: Any]])
    #expect(roots[0]["kind"] as? String == "text")
    #expect(roots[1]["kind"] as? String == "quote")
    #expect(roots[0]["heading"] as? Bool == true)
  }
}
