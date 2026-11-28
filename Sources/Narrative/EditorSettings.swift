import SwiftUI

/// Body text metrics. Defaults follow Scrapbox's editor: 15px text on a 28px line.
struct EditorMetrics: Equatable {
  static let fontSizeKey = "editorFontSize"
  static let lineHeightKey = "editorLineHeight"
  static let wrapWidthKey = "editorWrapWidth"
  static let headingFontSizeKey = "editorHeadingFontSize"
  static let headingLineHeightKey = "editorHeadingLineHeight"
  static let defaultFontSize = 15.0
  static let defaultLineHeight = 28.0
  static let defaultWrapWidth = 700.0
  static let defaultHeadingFontSize = 18.0
  static let defaultHeadingLineHeight = 28.0

  var fontSize = defaultFontSize
  var lineHeight = defaultLineHeight
  var wrapWidth = defaultWrapWidth
  var headingFontSize = defaultHeadingFontSize
  var headingLineHeight = defaultHeadingLineHeight
}

struct EditorSettingsView: View {
  private var themeSettings = EditorThemeSettings()
  @Environment(\.colorScheme) private var colorScheme
  private let fontFamilies = NSFontManager.shared.availableFontFamilies.sorted()

  private func colorBinding(_ hex: Binding<String>, fallback: NSColor) -> Binding<Color> {
    Binding(
      get: { Color(nsColor: NSColor(themeHex: hex.wrappedValue) ?? fallback) },
      set: { color in
        if let value = NSColor(color).themeHex { hex.wrappedValue = value }
      })
  }

  @AppStorage(EditorMetrics.fontSizeKey) private var fontSize = EditorMetrics.defaultFontSize
  @AppStorage(EditorMetrics.lineHeightKey) private var lineHeight = EditorMetrics.defaultLineHeight
  @AppStorage(EditorMetrics.wrapWidthKey) private var wrapWidth = EditorMetrics.defaultWrapWidth
  @AppStorage(EditorMetrics.headingFontSizeKey) private var headingFontSize =
    EditorMetrics.defaultHeadingFontSize
  @AppStorage(EditorMetrics.headingLineHeightKey) private var headingLineHeight =
    EditorMetrics.defaultHeadingLineHeight

  var body: some View {
    Form {
      Section("テーマ") {
        Picker("配色プリセット", selection: themeSettings.$preset) {
          ForEach(EditorThemePreset.allCases, id: \.rawValue) { preset in
            Text(preset.title).tag(preset.rawValue)
          }
        }
        .onChange(of: themeSettings.preset) { themeSettings.resetColors() }
        ColorPicker(
          "背景色",
          selection: colorBinding(
            themeSettings.$backgroundHex, fallback: themeSettings.theme.preset.background),
          supportsOpacity: false)
        ColorPicker(
          "文字色",
          selection: colorBinding(
            themeSettings.$textHex, fallback: themeSettings.theme.preset.text),
          supportsOpacity: false)
        ColorPicker(
          "リンク・選択色",
          selection: colorBinding(
            themeSettings.$accentHex, fallback: themeSettings.theme.preset.accent),
          supportsOpacity: false)
        Button("プリセットの配色に戻す") { themeSettings.resetColors() }
          .disabled(!themeSettings.hasCustomColors)
        fontPicker("フォント", selection: themeSettings.$fontFamily, inherited: "システムフォント")
        VStack(alignment: .leading, spacing: 8) {
          Text("書くことを、日常に。")
            .font(Font(themeSettings.theme.font(size: headingFontSize, heading: true)))
            .foregroundStyle(Color(nsColor: themeSettings.theme.headingText))
          Text("思いついた言葉を書き留める。Aa 0123")
            .font(Font(themeSettings.theme.font(size: fontSize)))
          HStack(alignment: .top, spacing: 8) {
            Rectangle().fill(Color(nsColor: themeSettings.theme.quoteBar)).frame(width: 3)
            Text("引用した言葉を、ここに。")
              .font(Font(themeSettings.theme.quoteFont(size: fontSize)))
              .foregroundStyle(Color(nsColor: themeSettings.theme.quoteText))
          }
          .fixedSize(horizontal: false, vertical: true)
          .padding(8)
          .frame(maxWidth: .infinity, alignment: .leading)
          .background(
            Color(nsColor: themeSettings.theme.quoteBackground), in: .rect(cornerRadius: 6))
          VStack(alignment: .leading, spacing: 6) {
            Text("swift")
              .font(Font(themeSettings.theme.codeFont(size: max(9, fontSize - 2), header: true)))
              .foregroundStyle(Color(nsColor: themeSettings.theme.codeHeader))
            Text("let message = \"Hello\"")
              .font(Font(themeSettings.theme.codeFont(size: fontSize)))
              .foregroundStyle(Color(nsColor: themeSettings.theme.codeText))
          }
          .padding(8)
          .frame(maxWidth: .infinity, alignment: .leading)
          .background(
            Color(nsColor: themeSettings.theme.codeBackground), in: .rect(cornerRadius: 6))
          Text("リンクのプレビュー").foregroundStyle(Color(nsColor: themeSettings.theme.accent))
        }
        .foregroundStyle(Color(nsColor: themeSettings.theme.text))
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .background(Color(nsColor: themeSettings.theme.background), in: .rect(cornerRadius: 8))
        .environment(\.colorScheme, themeSettings.theme.colorScheme ?? colorScheme)
        Text("本文とタイトルに反映します。見出し・引用・コードの書式は下で個別に設定できます。")
          .font(.caption).foregroundStyle(.secondary)
      }
      Section("エディタ") {
        row("フォントサイズ", value: $fontSize, range: 11...28, step: 1)
        row("行の高さ", value: $lineHeight, range: 16...56, step: 1)
        row("折り返し幅", value: $wrapWidth, range: 360...1400, step: 10)
      }
      Section("見出し") {
        colorPicker("文字色", hex: themeSettings.$headingTextHex, fallback: themeSettings.theme.text)
        fontPicker("フォント", selection: themeSettings.$headingFontFamily, inherited: "本文と同じ")
        row("フォントサイズ", value: $headingFontSize, range: 11...40, step: 1)
        row("行の高さ", value: $headingLineHeight, range: 16...72, step: 1)
      }
      Section("引用") {
        colorPicker(
          "文字色", hex: themeSettings.$quoteTextHex, fallback: themeSettings.theme.secondary)
        colorPicker("背景色", hex: themeSettings.$quoteBackgroundHex, fallback: .clear)
        Button("引用の背景を透明に戻す") { themeSettings.quoteBackgroundHex = "" }
          .disabled(themeSettings.quoteBackgroundHex.isEmpty)
        colorPicker(
          "引用線の色", hex: themeSettings.$quoteBarHex, fallback: themeSettings.theme.secondary)
        fontPicker("フォント", selection: themeSettings.$quoteFontFamily, inherited: "本文と同じ")
      }
      Section("コードブロック") {
        colorPicker("文字色", hex: themeSettings.$codeTextHex, fallback: themeSettings.theme.text)
        colorPicker(
          "背景色", hex: themeSettings.$codeBackgroundHex,
          fallback: themeSettings.theme.blockBackground)
        colorPicker(
          "言語名の色", hex: themeSettings.$codeHeaderHex, fallback: themeSettings.theme.secondary)
        fontPicker("フォント", selection: themeSettings.$codeFontFamily, inherited: "システム等幅フォント")
        Text("インラインコードにも同じフォントを使います。")
          .font(.caption).foregroundStyle(.secondary)
      }
      Section {
        Button("Scrapboxの初期値に戻す") {
          fontSize = EditorMetrics.defaultFontSize
          lineHeight = EditorMetrics.defaultLineHeight
          wrapWidth = EditorMetrics.defaultWrapWidth
          headingFontSize = EditorMetrics.defaultHeadingFontSize
          headingLineHeight = EditorMetrics.defaultHeadingLineHeight
        }
      }
    }
    .formStyle(.grouped)
    .frame(width: 520)
    .frame(height: 720)
  }

  private func colorPicker(
    _ title: String, hex: Binding<String>, fallback: NSColor
  ) -> some View {
    ColorPicker(
      title, selection: colorBinding(hex, fallback: fallback), supportsOpacity: false)
  }

  private func fontPicker(_ title: String, selection: Binding<String>, inherited: String)
    -> some View
  {
    Picker(title, selection: selection) {
      Text(inherited).tag("")
      ForEach(fontFamilies, id: \.self) { family in Text(family).tag(family) }
      if !selection.wrappedValue.isEmpty && !fontFamilies.contains(selection.wrappedValue) {
        Text("\(selection.wrappedValue)（利用不可）").tag(selection.wrappedValue)
      }
    }
  }

  private func row(
    _ title: String, value: Binding<Double>, range: ClosedRange<Double>, step: Double
  ) -> some View {
    LabeledContent(title) {
      HStack(spacing: 8) {
        Slider(value: value, in: range, step: step)
          .frame(width: 160)
        TextField("", value: value, format: .number)
          .frame(width: 52)
          .multilineTextAlignment(.trailing)
        Text("pt").foregroundStyle(.secondary)
        Stepper("", value: value, in: range, step: step).labelsHidden()
      }
    }
  }
}
