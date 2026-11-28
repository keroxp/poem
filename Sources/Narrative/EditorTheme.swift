import AppKit
import SwiftUI

enum EditorThemePreset: String, CaseIterable {
  case system, paper, sepia, midnight

  var title: String {
    switch self {
    case .system: "システム"
    case .paper: "ペーパー"
    case .sepia: "セピア"
    case .midnight: "ミッドナイト"
    }
  }

  var background: NSColor {
    switch self {
    case .system: .textBackgroundColor
    case .paper: NSColor(themeHex: "FAFAFA")!
    case .sepia: NSColor(themeHex: "F4ECD8")!
    case .midnight: NSColor(themeHex: "1E2430")!
    }
  }

  var text: NSColor {
    switch self {
    case .system: .labelColor
    case .paper: NSColor(themeHex: "262626")!
    case .sepia: NSColor(themeHex: "493D2A")!
    case .midnight: NSColor(themeHex: "DDE4EF")!
    }
  }

  var accent: NSColor {
    switch self {
    case .system: .linkColor
    case .paper: NSColor(themeHex: "245CC5")!
    case .sepia: NSColor(themeHex: "87521C")!
    case .midnight: NSColor(themeHex: "91BAFF")!
    }
  }
}

/// Display preferences only; documents retain semantic formatting and portable exports.
struct EditorTheme: Equatable {
  var preset = EditorThemePreset.system
  var backgroundHex = ""
  var textHex = ""
  var accentHex = ""
  var fontFamily = ""
  var headingTextHex = ""
  var quoteTextHex = ""
  var quoteBackgroundHex = ""
  var quoteBarHex = ""
  var codeTextHex = ""
  var codeBackgroundHex = ""
  var codeHeaderHex = ""
  var headingFontFamily = ""
  var quoteFontFamily = ""
  var codeFontFamily = ""

  var background: NSColor { NSColor(themeHex: backgroundHex) ?? preset.background }
  var text: NSColor { NSColor(themeHex: textHex) ?? preset.text }
  var accent: NSColor { NSColor(themeHex: accentHex) ?? preset.accent }
  var secondary: NSColor { text.translucent(0.65) }
  var blockBackground: NSColor { text.translucent(0.06) }
  var headingText: NSColor { NSColor(themeHex: headingTextHex) ?? text }
  var quoteText: NSColor { NSColor(themeHex: quoteTextHex) ?? secondary }
  var quoteBackground: NSColor { NSColor(themeHex: quoteBackgroundHex) ?? .clear }
  var quoteBar: NSColor { NSColor(themeHex: quoteBarHex) ?? secondary }
  var codeText: NSColor { NSColor(themeHex: codeTextHex) ?? text }
  var codeBackground: NSColor { NSColor(themeHex: codeBackgroundHex) ?? blockBackground }
  var codeHeader: NSColor { NSColor(themeHex: codeHeaderHex) ?? secondary }

  var selection: NSColor { accent.translucent(0.25) }

  var colorScheme: ColorScheme? {
    if backgroundHex.isEmpty && preset == .system { return nil }
    guard let rgb = background.usingColorSpace(.sRGB) else { return nil }
    let brightness =
      0.2126 * rgb.redComponent + 0.7152 * rgb.greenComponent + 0.0722 * rgb.blueComponent
    return brightness < 0.5 ? .dark : .light
  }

  func font(size: CGFloat, heading: Bool = false) -> NSFont {
    let family = heading && !headingFontFamily.isEmpty ? headingFontFamily : fontFamily
    guard !family.isEmpty,
      let font = NSFontManager.shared.font(
        withFamily: family, traits: [], weight: heading ? 9 : 5, size: size)
    else { return .systemFont(ofSize: size, weight: heading ? .semibold : .regular) }
    return font
  }

  func quoteFont(size: CGFloat) -> NSFont {
    guard !quoteFontFamily.isEmpty,
      let font = NSFontManager.shared.font(
        withFamily: quoteFontFamily, traits: [], weight: 5, size: size)
    else { return font(size: size) }
    return font
  }

  func codeFont(size: CGFloat, header: Bool = false) -> NSFont {
    guard !codeFontFamily.isEmpty,
      let font = NSFontManager.shared.font(
        withFamily: codeFontFamily, traits: [], weight: header ? 6 : 5, size: size)
    else { return .monospacedSystemFont(ofSize: size, weight: header ? .medium : .regular) }
    return font
  }

  func foreground(for style: NoteDocument.Style) -> NSColor {
    if style.isCode { return style.codeHeader ? codeHeader : codeText }
    if style.isQuote { return quoteText }
    return style.isHeading ? headingText : text
  }
}

/// Shared UserDefaults keys keep settings, previews and every open editor in sync.
struct EditorThemeSettings: DynamicProperty {
  @AppStorage("editorThemePreset") var preset = EditorThemePreset.system.rawValue
  @AppStorage("editorBackgroundColor") var backgroundHex = ""
  @AppStorage("editorTextColor") var textHex = ""
  @AppStorage("editorAccentColor") var accentHex = ""
  @AppStorage("editorFontFamily") var fontFamily = ""
  @AppStorage("editorHeadingTextColor") var headingTextHex = ""
  @AppStorage("editorQuoteTextColor") var quoteTextHex = ""
  @AppStorage("editorQuoteBackgroundColor") var quoteBackgroundHex = ""
  @AppStorage("editorQuoteBarColor") var quoteBarHex = ""
  @AppStorage("editorCodeTextColor") var codeTextHex = ""
  @AppStorage("editorCodeBackgroundColor") var codeBackgroundHex = ""
  @AppStorage("editorCodeHeaderColor") var codeHeaderHex = ""
  @AppStorage("editorHeadingFontFamily") var headingFontFamily = ""
  @AppStorage("editorQuoteFontFamily") var quoteFontFamily = ""
  @AppStorage("editorCodeFontFamily") var codeFontFamily = ""

  var theme: EditorTheme {
    EditorTheme(
      preset: EditorThemePreset(rawValue: preset) ?? .system,
      backgroundHex: backgroundHex, textHex: textHex, accentHex: accentHex,
      fontFamily: fontFamily,
      headingTextHex: headingTextHex,
      quoteTextHex: quoteTextHex,
      quoteBackgroundHex: quoteBackgroundHex,
      quoteBarHex: quoteBarHex,
      codeTextHex: codeTextHex,
      codeBackgroundHex: codeBackgroundHex,
      codeHeaderHex: codeHeaderHex,
      headingFontFamily: headingFontFamily,
      quoteFontFamily: quoteFontFamily,
      codeFontFamily: codeFontFamily)
  }

  var hasCustomColors: Bool {
    [
      backgroundHex, textHex, accentHex, headingTextHex, quoteTextHex, quoteBackgroundHex,
      quoteBarHex, codeTextHex, codeBackgroundHex, codeHeaderHex,
    ].contains { !$0.isEmpty }
  }

  func resetColors() {
    backgroundHex = ""
    textHex = ""
    accentHex = ""
    headingTextHex = ""
    quoteTextHex = ""
    quoteBackgroundHex = ""
    quoteBarHex = ""
    codeTextHex = ""
    codeBackgroundHex = ""
    codeHeaderHex = ""
  }
}

extension NSColor {
  convenience init?(themeHex: String) {
    guard themeHex.count == 6, let value = UInt32(themeHex, radix: 16) else { return nil }
    self.init(
      srgbRed: CGFloat((value >> 16) & 255) / 255,
      green: CGFloat((value >> 8) & 255) / 255, blue: CGFloat(value & 255) / 255, alpha: 1)
  }

  var themeHex: String? {
    guard let rgb = usingColorSpace(.sRGB) else { return nil }
    return String(
      format: "%02X%02X%02X", Int((rgb.redComponent * 255).rounded()),
      Int((rgb.greenComponent * 255).rounded()), Int((rgb.blueComponent * 255).rounded()))
  }
}

extension NSColor {
  /// This color at `alpha`, resolved for each appearance. `withAlphaComponent` on a system
  /// color fixes it to the appearance current when it is called, so a theme built in dark
  /// mode would draw white text on a light background.
  func translucent(_ alpha: CGFloat) -> NSColor {
    let base = self
    return NSColor(name: nil) { appearance in
      var resolved = base
      appearance.performAsCurrentDrawingAppearance {
        resolved = base.usingColorSpace(.sRGB) ?? base
      }
      return resolved.withAlphaComponent(alpha)
    }
  }
}
