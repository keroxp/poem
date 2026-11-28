import Foundation

/// Version 1 stores one complete note, including its stable ID and rich text.
struct NarrativeNoteFile: Codable {
  static let fileExtension = "narrative"
  private static let currentVersion = 1
  let note: Note

  private enum CodingKeys: String, CodingKey { case version, note }

  private init(note: Note) {
    self.note = note
  }

  init(from decoder: Decoder) throws {
    let values = try decoder.container(keyedBy: CodingKeys.self)
    let version = try values.decode(Int.self, forKey: .version)
    guard version == Self.currentVersion else {
      throw DecodingError.dataCorruptedError(
        forKey: .version, in: values, debugDescription: "Unsupported Narrative version: \(version)")
    }
    note = try values.decode(Note.self, forKey: .note)
  }

  func encode(to encoder: Encoder) throws {
    var values = encoder.container(keyedBy: CodingKeys.self)
    try values.encode(Self.currentVersion, forKey: .version)
    try values.encode(note, forKey: .note)
  }

  static func filename(for id: UUID) -> String {
    "\(id.uuidString.lowercased()).\(fileExtension)"
  }

  static func write(_ note: Note, to directory: URL) throws {
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
    let file = directory.appending(path: filename(for: note.id))
    try encoder.encode(Self(note: note)).write(to: file, options: .atomic)
  }
}
