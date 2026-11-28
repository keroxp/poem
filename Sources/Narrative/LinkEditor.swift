import AppKit
import SwiftUI

enum LinkAddress {
  static func parse(_ value: String) -> URL? {
    let text = value.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !text.isEmpty, !text.contains(where: { $0.isWhitespace }),
      var parts = URLComponents(string: text), let scheme = parts.scheme?.lowercased()
    else { return nil }
    parts.scheme = scheme
    if scheme == "http" || scheme == "https" {
      guard let host = parts.host, !host.isEmpty else { return nil }
    } else if scheme == "narrative" {
      guard parts.host == "page",
        parts.queryItems?.contains(where: { $0.name == "title" && !($0.value ?? "").isEmpty })
          == true
      else { return nil }
    } else {
      return nil
    }
    return parts.url
  }
}

struct LinkEditingContext {
  var range: NSRange
  var label: String
  var address: String
}

struct LinkEditorView: View {
  @State var label: String
  @State var address: String
  var canRemove: Bool
  var save: (String, URL) -> Void
  var remove: () -> Void
  var cancel: () -> Void
  @State private var error: String?
  @FocusState private var addressFocused: Bool

  var body: some View {
    VStack(alignment: .leading, spacing: 16) {
      Text(canRemove ? "リンクを編集" : "リンクを追加").font(.headline)
      Form {
        TextField("表示する文字", text: $label)
        TextField("リンク先", text: $address, prompt: Text("https://example.com"))
          .focused($addressFocused)
      }
      Text(error ?? " ")
        .font(.caption)
        .foregroundStyle(.red)
        .frame(height: 30, alignment: .topLeading)
      HStack {
        if canRemove { Button("リンクを解除", action: remove) }
        Spacer()
        Button("キャンセル", action: cancel).keyboardShortcut(.cancelAction)
        Button(canRemove ? "保存" : "追加") {
          guard let url = LinkAddress.parse(address) else {
            error = "有効な http:// または https:// のURLを入力してください。"
            return
          }
          save(label.isEmpty ? url.absoluteString : label, url)
        }
        .keyboardShortcut(.defaultAction)
      }
    }
    .padding(20)
    .frame(width: 440)
    .onAppear { addressFocused = true }
  }
}
