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
  @AppStorage(EditorMetrics.fontSizeKey) private var fontSize = EditorMetrics.defaultFontSize
  @AppStorage(EditorMetrics.lineHeightKey) private var lineHeight = EditorMetrics.defaultLineHeight
  @AppStorage(EditorMetrics.wrapWidthKey) private var wrapWidth = EditorMetrics.defaultWrapWidth
  @AppStorage(EditorMetrics.headingFontSizeKey) private var headingFontSize =
    EditorMetrics.defaultHeadingFontSize
  @AppStorage(EditorMetrics.headingLineHeightKey) private var headingLineHeight =
    EditorMetrics.defaultHeadingLineHeight

  var body: some View {
    Form {
      Section("エディタ") {
        row("フォントサイズ", value: $fontSize, range: 11...28, step: 1)
        row("行の高さ", value: $lineHeight, range: 16...56, step: 1)
        row("折り返し幅", value: $wrapWidth, range: 360...1400, step: 10)
      }
      Section("見出し") {
        row("フォントサイズ", value: $headingFontSize, range: 11...40, step: 1)
        row("行の高さ", value: $headingLineHeight, range: 16...72, step: 1)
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
    .frame(width: 420)
    .fixedSize(horizontal: false, vertical: true)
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
