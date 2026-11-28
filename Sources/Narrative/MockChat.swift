import SwiftUI

private struct ChatMessage: Identifiable {
  let id = UUID()
  let text: String
  var fromUser = false
}

private struct Correction {
  let noteID: UUID
  let original: String
  let replacement: String
  let snapshot: NoteDocument
}

struct MockChat: View {
  let note: Note?
  let store: NoteStore
  @State private var input = ""
  @State private var messages: [ChatMessage] = []
  @State private var correction: Correction?

  private let rules = [("コーヒを", "コーヒーを"), ("こんにちわ", "こんにちは"), ("シュミレーション", "シミュレーション")]

  var body: some View {
    VStack(spacing: 0) {
      HStack {
        Label("AIチャット", systemImage: "bubble.left.and.text.bubble.right")
          .font(.system(size: 14, weight: .semibold))
        Spacer()
        Text("モック").font(.caption.weight(.medium))
          .padding(.horizontal, 7).padding(.vertical, 3)
          .background(WorkspacePalette.control, in: Capsule())
          .foregroundStyle(.secondary)
      }
      .padding(14)
      Divider()
      ScrollViewReader { proxy in
        ScrollView {
          VStack(alignment: .leading, spacing: 14) {
            if messages.isEmpty {
              Text("メモについて相談できます。")
                .foregroundStyle(.secondary)
              Button("校正を試す", systemImage: "text.magnifyingglass") {
                send("このメモを校正して")
              }
              .disabled(note == nil)
            }
            ForEach(messages) { message in
              VStack(alignment: .leading, spacing: 4) {
                Text(message.fromUser ? "自分" : "narrative")
                  .font(.caption.weight(.semibold))
                  .foregroundStyle(.secondary)
                Text(message.text)
                  .font(.callout)
                  .textSelection(.enabled)
              }
              .padding(.horizontal, message.fromUser ? 12 : 2)
              .padding(.vertical, message.fromUser ? 9 : 2)
              .background(
                message.fromUser ? Color.blue.opacity(0.16) : .clear,
                in: RoundedRectangle(cornerRadius: 13)
              )
              .frame(maxWidth: .infinity, alignment: message.fromUser ? .trailing : .leading)
            }
            if let correction {
              correctionCard(correction)
            }
            Color.clear.frame(height: 1).id("bottom")
          }
          .padding(14)
        }
        .onChange(of: messages.count) {
          withAnimation { proxy.scrollTo("bottom", anchor: .bottom) }
        }
      }

      VStack(alignment: .leading, spacing: 8) {
        TextField("メモについて聞く…", text: $input, axis: .vertical)
          .textFieldStyle(.plain)
          .font(.callout)
          .lineLimit(1...4)
          .onSubmit(sendInput)
        HStack {
          Spacer()
          Button(action: sendInput) {
            Image(systemName: "arrow.up")
              .font(.system(size: 13, weight: .semibold))
              .foregroundStyle(.white)
              .frame(width: 28, height: 28)
              .background(.blue, in: Circle())
          }
          .buttonStyle(.plain)
          .disabled(input.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
          .accessibilityLabel("送信")
        }
      }
      .padding(11)
      .background(WorkspacePalette.control, in: RoundedRectangle(cornerRadius: 13))
      .overlay(RoundedRectangle(cornerRadius: 13).strokeBorder(.primary.opacity(0.08)))
      .padding(12)
    }
    .background(WorkspacePalette.canvas)
  }

  private func correctionCard(_ proposal: Correction) -> some View {
    let applicable = note?.id == proposal.noteID && note?.document == proposal.snapshot
    return VStack(alignment: .leading, spacing: 8) {
      Text("修正案").font(.caption.weight(.semibold))
      Text(proposal.original).strikethrough().foregroundStyle(.red)
      Text(proposal.replacement).foregroundStyle(.teal)
      if !applicable {
        Text("元の本文を開くか、校正をやり直してください。")
          .font(.caption)
          .foregroundStyle(.secondary)
      }
      HStack {
        Spacer()
        Button("見送る") {
          correction = nil
          messages.append(ChatMessage(text: "修正を見送りました。"))
        }
        Button("採用") {
          guard applicable,
            store.applyCorrection(
              to: proposal.noteID, expectedDocument: proposal.snapshot,
              original: proposal.original, replacement: proposal.replacement
            )
          else { return }
          correction = nil
          messages.append(ChatMessage(text: "本文に修正を反映しました。"))
        }
        .buttonStyle(.borderedProminent)
        .disabled(!applicable)
      }
    }
    .padding(10)
    .background(WorkspacePalette.control, in: RoundedRectangle(cornerRadius: 11))
  }

  private func sendInput() {
    let prompt = input.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !prompt.isEmpty else { return }
    input = ""
    send(prompt)
  }

  private func send(_ prompt: String) {
    messages.append(ChatMessage(text: prompt, fromUser: true))
    correction = nil
    let wantsReview = ["校正", "誤字", "表記", "チェック"].contains { prompt.contains($0) }
    if wantsReview {
      guard let note else {
        messages.append(ChatMessage(text: "校正するメモを開いてください。"))
        return
      }
      if let rule = rules.first(where: { note.document.containsProse($0.0) }) {
        correction = Correction(
          noteID: note.id, original: rule.0, replacement: rule.1, snapshot: note.document)
        messages.append(ChatMessage(text: "「\(note.displayTitle)」に修正案が1件あります。"))
      } else {
        messages.append(ChatMessage(text: "このメモではサンプルの校正ルールに該当する箇所はありませんでした。"))
      }
    } else if let note {
      messages.append(
        ChatMessage(text: "「\(note.displayTitle)」を開いています。記事にするなら、まず一番伝えたいことを一文にしてみましょう。"))
    } else {
      messages.append(ChatMessage(text: "メモを開いて、書きたいことや推敲したい箇所を教えてください。"))
    }
  }
}
