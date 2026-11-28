import AppKit
import SwiftUI

@main
struct NarrativeApp: App {
  @State private var store = NoteStore()
  @State private var selection: UUID?

  var body: some Scene {
    WindowGroup("narrative", id: "main") {
      Workspace(store: store, selection: $selection)
        .frame(minWidth: 840, minHeight: 500)
    }
    .defaultSize(width: 1180, height: 740)
    .windowToolbarStyle(.unifiedCompact)
    .commands {
      CommandGroup(replacing: .newItem) {
        Button("新規メモ") { selection = store.create() ?? selection }
          .keyboardShortcut("n")
      }
    }
  }
}

struct Workspace: View {
  let store: NoteStore
  @Binding var selection: UUID?
  @State private var query = ""
  @State private var chatVisible = true
  @State private var copied = false
  @State private var bodyFocusRequest = 0
  @FocusState private var titleFocused: Bool

  private var note: Note? { store.notes.first { $0.id == selection } }
  private var visibleNotes: [Note] {
    let sorted = store.notes.sorted { $0.modified > $1.modified }
    guard !query.isEmpty else { return sorted }
    return sorted.filter {
      $0.displayTitle.localizedStandardContains(query)
        || $0.document.plainText.localizedStandardContains(query)
    }
  }

  var body: some View {
    VStack(spacing: 0) {
      if let error = store.error {
        HStack {
          Label(error, systemImage: "exclamationmark.circle")
          Spacer()
          if !store.notes.isEmpty { Button("再試行", action: store.save) }
        }
        .padding(10)
        .background(.orange.opacity(0.12))
      }
      HSplitView {
        sidebar.frame(minWidth: 190, idealWidth: 230, maxWidth: 310)
        Group {
          if let note {
            editor(note).id(note.id)
          } else {
            ContentUnavailableView("メモを選択", systemImage: "note.text")
          }
        }
        .frame(minWidth: 365, maxWidth: .infinity, maxHeight: .infinity)
        if chatVisible {
          MockChat(note: note, store: store)
            .frame(minWidth: 250, idealWidth: 310, maxWidth: 420)
        }
      }
    }
    .tint(.blue)
    .background(WorkspacePalette.canvas)
    .toolbar {
      ToolbarItemGroup(placement: .primaryAction) {
        Menu {
          Button("Markdownをコピー") {
            guard let note else { return }
            copy(note.document.markdown)
          }
          Button("Scrapbox用にコピー") {
            guard let note else { return }
            copy(note.scrapboxSource)
          }
        } label: {
          Label(
            copied ? "コピー済み" : "コピー",
            systemImage: copied ? "checkmark" : "doc.on.doc")
        }
        .help("MarkdownまたはScrapbox形式でコピー")
        .disabled(note == nil)
        Button {
          chatVisible.toggle()
        } label: {
          Label("AIチャット", systemImage: "sidebar.right")
        }
        .help(chatVisible ? "AIチャットを隠す" : "AIチャットを表示")
      }
    }
    .onAppear {
      if selection == nil { selection = visibleNotes.first?.id }
    }
    .onChange(of: note?.document) { copied = false }
    .onChange(of: note?.title) { copied = false }
    .onChange(of: selection) {
      copied = false
      if note?.title.isEmpty == true {
        query = ""
        titleFocused = true
      }
    }
  }

  private var sidebar: some View {
    VStack(spacing: 12) {
      HStack {
        Text("メモ")
          .font(.system(size: 18, weight: .semibold))
        Spacer()
        Button {
          guard let id = store.create() else { return }
          query = ""
          selection = id
        } label: {
          Image(systemName: "square.and.pencil")
            .frame(width: 26, height: 26)
            .background(WorkspacePalette.control, in: RoundedRectangle(cornerRadius: 7))
        }
        .buttonStyle(.borderless)
        .accessibilityLabel("新規メモ")
        .help("新規メモ（⌘N）")
      }
      .padding(.horizontal, 14)

      HStack(spacing: 6) {
        Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
        TextField("メモを検索", text: $query)
          .textFieldStyle(.plain)
        if !query.isEmpty {
          Button("検索をクリア", systemImage: "xmark.circle.fill") { query = "" }
            .labelStyle(.iconOnly)
            .buttonStyle(.plain)
        }
      }
      .padding(9)
      .background(WorkspacePalette.control, in: RoundedRectangle(cornerRadius: 8))
      .padding(.horizontal, 12)

      ScrollView {
        LazyVStack(spacing: 3) {
          ForEach(visibleNotes) { item in
            Button {
              selection = item.id
            } label: {
              HStack(alignment: .top, spacing: 9) {
                Image(systemName: "note.text")
                  .foregroundStyle(selection == item.id ? Color.blue : .secondary)
                  .padding(.top, 2)
                VStack(alignment: .leading, spacing: 4) {
                  Text(item.displayTitle)
                    .font(.callout.weight(selection == item.id ? .semibold : .medium))
                    .lineLimit(1)
                  let summary = item.document.plainText.split(whereSeparator: \.isNewline).first
                  Text(summary.map(String.init) ?? "本文なし")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                }
                Spacer(minLength: 0)
              }
              .padding(.horizontal, 10)
              .padding(.vertical, 9)
              .frame(maxWidth: .infinity, alignment: .leading)
              .background(
                selection == item.id ? WorkspacePalette.selection : .clear,
                in: RoundedRectangle(cornerRadius: 8)
              )
              .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityAddTraits(selection == item.id ? [.isSelected] : [])
          }
        }
        .padding(.horizontal, 10)
      }
      if !query.isEmpty && visibleNotes.isEmpty {
        Text("一致するメモがありません")
          .font(.caption)
          .foregroundStyle(.secondary)
          .padding(.bottom, 12)
      }
    }
    .padding(.top, 16)
    .frame(maxHeight: .infinity)
    .background(WorkspacePalette.sidebar)
  }

  private func editor(_ note: Note) -> some View {
    VStack(spacing: 0) {
      VStack(alignment: .leading, spacing: 14) {
        TextField(
          "タイトル",
          text: Binding(
            get: { store.notes.first { $0.id == note.id }?.title ?? "" },
            set: { store.edit(note.id, title: $0) }
          )
        )
        .textFieldStyle(.plain)
        .font(.system(size: 30, weight: .semibold))
        .focused($titleFocused)
        .onSubmit { bodyFocusRequest += 1 }
        .padding(.top, 34)
        .accessibilityLabel("メモのタイトル")

        NarrativeEditor(
          document: Binding(
            get: { store.notes.first { $0.id == note.id }?.document ?? NoteDocument() },
            set: { store.edit(note.id, document: $0) }
          ),
          focusRequest: bodyFocusRequest,
          codeBlockRequest: codeBlockRequest,
          open: openLink)
      }
      .frame(maxWidth: 660)
      .padding(.horizontal, 32)
      .frame(maxWidth: .infinity, maxHeight: .infinity)

      Divider()
      HStack {
        Text("\(note.document.plainText.count) 文字")
        Spacer()
        Menu {
          Button("コードブロックを挿入／終了") { codeBlockRequest += 1 }
          Button("編集操作") { showSyntax = true }
        } label: {
          Label("編集操作", systemImage: "ellipsis.circle")
        }
        .menuStyle(.borderlessButton)
        .fixedSize()
        .popover(isPresented: $showSyntax) {
          VStack(alignment: .leading, spacing: 9) {
            Text("ルートで ⌘Enter  子リストを開始")
            Text("見出し直下で ⌘Enter  ブロックを分割")
            Text("⌃⌘C  コードブロックを挿入／終了")
            Text("コードブロック内で ⌘Enter  通常行に戻る")
            Text("文字を選択して右クリック  文字装飾")
            Text("Tab / Shift-Tab  リスト・字下げ")
            Text("Control + 矢印キー  行の移動")
          }
          .font(.callout)
          .padding(14)
        }
      }
      .font(.caption)
      .foregroundStyle(.secondary)
      .padding(.horizontal, 16)
      .padding(.vertical, 9)
    }
    .background(WorkspacePalette.canvas)
  }

  @State private var showSyntax = false
  @State private var codeBlockRequest = 0

  private func copy(_ text: String) {
    NSPasteboard.general.clearContents()
    copied = NSPasteboard.general.setString(text, forType: .string)
  }

  private func openLink(_ url: URL) {
    if url.scheme == "narrative",
      let title = URLComponents(url: url, resolvingAgainstBaseURL: false)?
        .queryItems?.first(where: { $0.name == "title" })?.value
    {
      query = ""
      if let target = store.notes.first(where: { $0.displayTitle == title }) {
        selection = target.id
      }
    } else if url.scheme == "http" || url.scheme == "https" {
      NSWorkspace.shared.open(url)
    }
  }
}

enum WorkspacePalette {
  static let sidebar = adaptive(light: 0.955, dark: 0.15)
  static let canvas = adaptive(light: 0.995, dark: 0.105)
  static let control = adaptive(light: 0.915, dark: 0.195)
  static let selection = adaptive(light: 0.89, dark: 0.22)

  private static func adaptive(light: CGFloat, dark: CGFloat) -> Color {
    Color(
      nsColor: NSColor(name: nil) { appearance in
        let isDark = appearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
        return NSColor(white: isDark ? dark : light, alpha: 1)
      })
  }
}
