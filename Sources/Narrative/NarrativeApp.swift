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
    NavigationSplitView {
      sidebar
        .navigationSplitViewColumnWidth(min: 190, ideal: 240, max: 320)
    } detail: {
      Group {
        if let note {
          editor(note).id(note.id)
        } else {
          ContentUnavailableView("メモを選択", systemImage: "note.text")
        }
      }
      .frame(minWidth: 365, maxWidth: .infinity, maxHeight: .infinity)
      .safeAreaInset(edge: .top, spacing: 0) { errorBanner }
      .inspector(isPresented: $chatVisible) {
        MockChat(note: note, store: store)
          .inspectorColumnWidth(min: 250, ideal: 310, max: 420)
      }
    }
    .searchable(text: $query, placement: .sidebar, prompt: "メモを検索")
    .toolbar {
      ToolbarItem(placement: .primaryAction) {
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
      }
      ToolbarSpacer(.fixed, placement: .primaryAction)
      ToolbarItem(placement: .primaryAction) {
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

  @ViewBuilder
  private var errorBanner: some View {
    if let error = store.error {
      HStack {
        Label(error, systemImage: "exclamationmark.circle")
        Spacer()
        if !store.notes.isEmpty { Button("再試行", action: store.save) }
      }
      .padding(10)
      .glassEffect(.regular.tint(.orange.opacity(0.25)), in: .rect(cornerRadius: 12))
      .padding(.horizontal, 12)
      .padding(.top, 6)
    }
  }

  private var sidebar: some View {
    List(selection: $selection) {
      ForEach(visibleNotes) { item in
        VStack(alignment: .leading, spacing: 3) {
          Text(item.displayTitle)
            .font(.body.weight(.medium))
            .lineLimit(1)
          let summary = item.document.plainText.split(whereSeparator: \.isNewline).first
          Text(summary.map(String.init) ?? "本文なし")
            .font(.caption)
            .foregroundStyle(.secondary)
            .lineLimit(1)
        }
        .padding(.vertical, 2)
        .tag(item.id)
      }
    }
    .overlay {
      if !query.isEmpty && visibleNotes.isEmpty {
        Text("一致するメモがありません")
          .font(.caption)
          .foregroundStyle(.secondary)
      }
    }
    .navigationTitle("メモ")
    .toolbar {
      ToolbarItem {
        Button {
          guard let id = store.create() else { return }
          query = ""
          selection = id
        } label: {
          Label("新規メモ", systemImage: "square.and.pencil")
        }
        .help("新規メモ（⌘N）")
      }
    }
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
    }
    .safeAreaInset(edge: .bottom, spacing: 0) {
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
