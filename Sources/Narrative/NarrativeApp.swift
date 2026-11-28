import AppKit
import SwiftUI

@main
struct NarrativeApp: App {
  @State private var store = NoteStore()
  @State private var selection: UUID?

  var body: some Scene {
    WindowGroup(AppBuild.windowTitle("Narrative"), id: "main") {
      Workspace(store: store, selection: $selection)
        .frame(minWidth: 840, minHeight: 500)
    }
    .defaultSize(width: 1180, height: 740)
    .commands {
      CommandGroup(replacing: .appInfo) {
        Button("\(AppBuild.name)について", action: AppBuild.showAbout)
      }
      CommandGroup(replacing: .newItem) {
        Button("新規メモ") { selection = store.create() ?? selection }
          .keyboardShortcut("n")
      }
    }
    Settings {
      EditorSettingsView()
    }
  }
}

struct Workspace: View {
  let store: NoteStore
  @Binding var selection: UUID?
  @State private var query = ""
  private var themeSettings = EditorThemeSettings()
  @Environment(\.colorScheme) private var colorScheme
  @AppStorage(EditorMetrics.fontSizeKey) private var fontSize = EditorMetrics.defaultFontSize
  @AppStorage(EditorMetrics.lineHeightKey) private var lineHeight = EditorMetrics.defaultLineHeight
  @AppStorage(EditorMetrics.wrapWidthKey) private var wrapWidth = EditorMetrics.defaultWrapWidth
  @AppStorage(EditorMetrics.headingFontSizeKey) private var headingFontSize =
    EditorMetrics.defaultHeadingFontSize
  @AppStorage(EditorMetrics.headingLineHeightKey) private var headingLineHeight =
    EditorMetrics.defaultHeadingLineHeight
  @State private var chatVisible = true
  @State private var copied = false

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
      .navigationTitle(AppBuild.windowTitle(note?.displayTitle ?? "Narrative"))
      .safeAreaInset(edge: .top, spacing: 0) { errorBanner }
      .inspector(isPresented: $chatVisible) {
        MockChat(note: note, store: store)
          .inspectorColumnWidth(min: 250, ideal: 310, max: 420)
      }
    }
    .searchable(text: $query, placement: .sidebar, prompt: "メモを検索")
    .toolbar {
      ToolbarItemGroup(placement: .principal) {
        Menu {
          Button("太字", systemImage: "bold") { send(.decoration(.bold)) }
          Button("斜体", systemImage: "italic") { send(.decoration(.italic)) }
          Button("取り消し線", systemImage: "strikethrough") { send(.decoration(.strike)) }
          Button("インラインコード", systemImage: "chevron.left.forwardslash.chevron.right") {
            send(.decoration(.code))
          }
          Divider()
          Button("リンクを追加・編集…", systemImage: "link") { send(.link) }
        } label: {
          Label("文字装飾", systemImage: "textformat")
        }
        .help("文字装飾")
        .disabled(note == nil)
        Button {
          send(.codeBlock)
        } label: {
          Label("コードブロック", systemImage: "curlybraces")
        }
        .help("コードブロックを挿入／終了（⌃⌘C）")
        .disabled(note == nil)
        Button {
          send(.quote)
        } label: {
          Label("引用", systemImage: "text.quote")
        }
        .help("引用を挿入／解除")
        .disabled(note == nil)
      }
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
            systemImage: copied ? "checkmark" : "doc")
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
      if note?.title.isEmpty == true { query = "" }
    }
  }

  @ViewBuilder
  private var errorBanner: some View {
    if let error = store.error {
      HStack {
        Label(error, systemImage: "exclamationmark.circle")
        Spacer()
        if store.hasUnsavedNotes { Button("再試行", action: store.save) }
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
    NarrativeEditor(
      title: Binding(
        get: { store.notes.first { $0.id == note.id }?.title ?? "" },
        set: { store.edit(note.id, title: $0) }
      ),
      document: Binding(
        get: { store.notes.first { $0.id == note.id }?.document ?? NoteDocument() },
        set: { store.edit(note.id, document: $0) }
      ),
      command: command,
      metrics: EditorMetrics(
        fontSize: fontSize, lineHeight: lineHeight, wrapWidth: wrapWidth,
        headingFontSize: headingFontSize, headingLineHeight: headingLineHeight),
      theme: themeSettings.theme,
      open: openLink
    )
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .safeAreaInset(edge: .bottom, spacing: 0) {
      HStack {
        Text("\(note.document.plainText.count) 文字")
        Spacer()
      }
      .font(.caption)
      .foregroundStyle(.secondary)
      .padding(.horizontal, 16)
      .padding(.vertical, 9)
      .background(Color(nsColor: themeSettings.theme.background))
      .foregroundStyle(Color(nsColor: themeSettings.theme.secondary))
    }
    .environment(\.colorScheme, themeSettings.theme.colorScheme ?? colorScheme)
  }

  @State private var command: EditorCommand?

  private func send(_ action: EditorCommand.Action) {
    command = EditorCommand(id: (command?.id ?? 0) + 1, action: action)
  }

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
