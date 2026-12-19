# テーマと文字装飾の仕様

VS Code の配色テーマと同じ考え方で、見た目を**テーマ**と**設定**に分けます。

- **テーマ**: 色、形、既定のフォント、文字装飾をまとめた JSON です。組み込みテーマも、読み込んだテーマも同じ形式で、1つの一覧に並びます。
- **設定**: 使うテーマ、テーマごとの配色と形の調整、優先するフォントや文字サイズなどを保存します。

テーマは CSS 変数のスタイルシートに変換して適用します。実装は `src/theme.ts`（形式・検証・CSS 変換・一覧と設定の操作）、`src/builtin-themes.ts`（組み込みテーマの読み込み）、`src/settings.ts`（設定ダイアログ・保存・適用）です。

| VS Code | Poem |
| --- | --- |
| 配色テーマの拡張機能（`*-color-theme.json`） | テーマの JSON（`src/themes/*.json`、読み込んだ JSON） |
| `workbench.colorTheme` | `colorTheme` |
| `workbench.colorCustomizations` の `"[テーマ名]"` | `colorCustomizations`（テーマの id ごと） |
| `tokenColors` | `decorations` |
| `editor.fontSize` などのエディタ設定 | 文字組みの設定 |

## テーマ JSON

文字コードは UTF-8、拡張子は `.json`、サイズは256KBまでです。組み込みテーマは [`src/themes/`](src/themes/)、サンプルは [`examples/theme.json`](examples/theme.json) にあります。

組み込みテーマには、すべての色と装飾を書いてあります。テーマを作るときの雛形に使えます。

```json
{
  "format": "poem-theme",
  "version": 1,
  "name": "夜の読書",
  "type": "dark",
  "colors": {
    "background": "#1b2029",
    "foreground": "#e4e0d8",
    "accent": "#f2b16b",
    "heading.foreground": "#ffd9a8",
    "quote.border": "#f2b16b"
  },
  "shape": {
    "controlRadius": 4,
    "panelRadius": 8
  },
  "decorations": {
    "bold": { "fontWeight": 800, "color": "#ffd9a8" },
    "link": { "color": "#f2b16b", "textDecorationStyle": "dotted" }
  }
}
```

| キー | 必須 | 内容 |
| --- | --- | --- |
| `format` | はい | `"poem-theme"` |
| `version` | はい | `1` |
| `type` | はい | `"light"` または `"dark"`。書かれていない色の既定値と、ウィンドウの外観を決める |
| `name` | いいえ | テーマ名（80文字以内）。省略するとファイル名 |
| `colors` | いいえ | 色。書かれていない色は既定値で補う |
| `shape` | いいえ | 角丸と枠線の太さ |
| `fonts` | いいえ | テーマで使う既定のフォント |
| `decorations` | いいえ | 文字装飾のスタイル |

### `fonts`

`bodyFont`、`headingFont`、`quoteFont`、`codeFont` に、優先順でフォント名を1〜8件指定できます。`serif` や `monospace` などの総称も指定できます。

```json
{ "bodyFont": ["Hiragino Mincho ProN", "Yu Mincho", "serif"] }
```

トピックと引用は、専用のフォント指定がなければ本文と同じフォントを使います。設定画面で入力したフォントはテーマの既定より優先します。欄を空にするとテーマで指定したフォントが使われます。

### `shape`

値は px 単位の整数です。角丸を `0` にすると四角になります。

| キー | 範囲 | 用途 |
| --- | --- | --- |
| `controlRadius` | 0〜24 | ボタン、入力欄、サイドバーの文書項目の角丸 |
| `panelRadius` | 0〜24 | サイドバーや設定内のパネル、設定の表示例の角丸 |
| `dialogRadius` | 0〜24 | ダイアログと設定画面の角丸（標準 14）。メニューとツールチップは `controlRadius`。未指定で `panelRadius` だけ指定した場合は、`panelRadius` と同じ値になります |
| `overlayShadow` | 0〜24 | メニュー・ツールチップ・ダイアログの影の大きさ（標準 6）。`0` で影なし |
| `codeBlockRadius` | 0〜24 | コードブロックの角丸 |
| `inlineCodeRadius` | 0〜16 | インラインコードの角丸。`decorations.inlineCode.borderRadius` より優先 |
| `borderWidth` | 1〜4 | パネルや操作部品の枠線の太さ |
| `explorerPadding` | 0〜32 | サイドバー・下パネルの内側の余白（標準 8） |
| `explorerGap` | 0〜40 | サイドバー内の道具どうしの間隔（標準 16） |
| `explorerSplitGap` | 0〜40 | 旧テーマとの互換用。現在の表示・操作領域には反映しない。全リサイズ境界の操作領域は共通7px |
| `explorerBorderWidth` | 0〜4 | 道具メニューの枠線の太さ（標準 1）。`0` で消える。パネル・ペイン・バーの区切り線は共通1pxで、この設定の対象外 |

省略した項目は `src/theme.ts` の `shapeFields` で定義した共通既定値を使います。角丸は操作部品6・パネル14・コードブロック5・インラインコード4、枠線は1pxです。設定画面・本体・カタログで同じ値を使います。インラインコード装飾に明示された `decorations.inlineCode.borderRadius` は、`shape.inlineCodeRadius` が未指定なら引き続き優先します。設定の「角丸・余白・枠線（px）」で調整した値はテーマごとに保存され、「テーマの形に戻す」で解除できます。

### `colors`

色は `#rgb` `#rgba` `#rrggbb` `#rrggbbaa` `transparent` で指定します。

基本色は、書かれていなければ `type` ごとの既定値になります。ライトの既定値はペーパー、ダークの既定値はミッドナイトと同じです。

| キー | CSS 変数 | 用途 |
| --- | --- | --- |
| `background` | `--paper` | 背景 |
| `foreground` | `--text` | 文字 |
| `muted` | `--muted` | 補助の文字（箇条書きの記号、引用、ルビ、ボタンの文字など） |
| `markup` | `--markup` | ボタンの枠のホバー、Web 単体表示の引用線 |
| `accent` | `--accent` | リンク、選択範囲、フォーカス枠 |
| `error` | `--error` | エラー表示 |
| `border` | `--border` | 区切り線、入力欄の枠 |
| `surface` | `--surface` | ボタン・入力欄の面 |
| `code` | `--code` | Web 単体表示のコードの背景 |
| `mark` | `--mark` | サイドバーのロゴ（ワードマーク）の背景 |

要素の色は、色の値の代わりに基本色の名前（`"foreground"` など）を書くと、その基本色を参照します。参照した基本色を設定画面でカスタマイズすると、要素の色も変わります。書かれていなければ、次の基本色を参照します。

| キー | CSS 変数 | 既定値 |
| --- | --- | --- |
| `heading.foreground` | `--editor-heading-text` | `foreground`（タイトル行にも適用） |
| `quote.foreground` | `--editor-quote-text` | `muted` |
| `quote.background` | `--editor-quote-background` | 透明 |
| `quote.border` | `--editor-quote-bar` | `muted` |
| `codeBlock.foreground` | `--editor-code-text` | `foreground`（インラインコードにも適用） |
| `codeBlock.background` | `--editor-code-background` | `surface`（インラインコードにも適用） |
| `ruby.foreground` | `--editor-ruby-text` | `muted`（ルビの読み） |

### `decorations`

本文中の文字範囲に付く装飾は8種類で、本文とは別に管理します（`src/note.ts` の `marks`）。表示は `src/decorations.ts` がクラスを付け、既定の見た目は `src/style.css` にあります。

| キー | 装飾 | 内部名 | 要素・クラス | 既定の見た目 |
| --- | --- | --- | --- | --- |
| `bold` | 太字 | `bold` | `.note-strong` | `font-weight: 700` |
| `italic` | 斜体 | `italic` | `.note-emphasis` | `font-style: italic` |
| `underline` | 下線 | `underline` | `.note-underline` | 下線（`text-underline-offset: 0.18em`） |
| `strike` | 取り消し線 | `strike` | `.note-strike` | `text-decoration: line-through` |
| `inlineCode` | インラインコード | `code` | `.note-inline-code` | 等幅フォント、1em（周りの文字と同じ大きさ）、コードブロックの色、角丸4px、左右に余白 |
| `emphasis` | 強調（傍点） | `emphasis` | `.note-dots` | 黒ゴマ点（`text-emphasis: filled sesame`）、横書きは上 |
| `ruby` | ルビ | `ruby` | `<ruby class="note-ruby">` と `<rt>` | 読みは親文字の上に均等割り付け、`ruby.foreground`、0.5em |
| `link` | リンク | `link` | `<a class="note-link">` | アクセント色、下線 |

- 行の範囲から外れる分は表示しません。タイトル行（1行目）には付きません。
- ルビとリンクは値（読み、URL）を持ちます。値のない範囲は表示しません。
- コードブロック内では、リンクを表示しません（範囲は保持します）。
- 本文の Web URL は自動でリンクになり、同じ `.note-link` で表示します。
- `ruby` のスタイルは親文字に付きます。読みの色は `colors` の `ruby.foreground` で変えます。

各装飾には次のプロパティだけを指定できます。CSS を自由に書くことはできません。

| プロパティ | 値 | 使える装飾 |
| --- | --- | --- |
| `color` `backgroundColor` `textDecorationColor` | 色、または `currentColor` | すべて |
| `fontWeight` | `normal`、`bold`、100〜900（100刻み。数値でも文字列でも可） | すべて |
| `fontStyle` | `normal` `italic` `oblique` | すべて |
| `textDecorationLine` | `none`、または `underline` `line-through` `overline` を空白区切り | すべて |
| `textDecorationStyle` | `solid` `double` `dotted` `dashed` `wavy` | すべて |
| `fontFamily` | フォント名（120文字以内） | すべて |
| `borderRadius` | 0〜16（px） | `inlineCode` |
| `textEmphasisStyle` | `filled`・`open` と `dot` `circle` `double-circle` `triangle` `sesame` の組み合わせ（例: `filled circle`） | `emphasis` |
| `textEmphasisColor` | 色、または `currentColor` | `emphasis` |

### 検証

- 検証に1つでも失敗すると、テーマを追加しません。未対応のキー、`type` の誤り、不正な色などは、失敗した項目のパスと理由を最大6件表示します（例: `colors.accent: #rrggbb などの色で指定してください`）。
- 組み込みテーマも同じ検証を通します（テストで確認）。

## テーマの一覧と管理

| 種類 | id | 内容 |
| --- | --- | --- |
| 組み込み | 下の表を参照 | `src/themes/*.json`。削除できない |
| 読み込んだテーマ | `user-…` | 「JSONから読み込む…」で追加。削除できる |

| 組み込みテーマ | id | `type` | 内容 |
| --- | --- | --- | --- |
| ペーパー | `paper` | `light` | ライトの既定値 |
| セピア | `sepia` | `light` | 生成り色の背景 |
| ミッドナイト | `midnight` | `dark` | 青みのダーク。ダークの既定値 |
| ダーク | `dark` | `dark` | 旧 Swift 版で「システム」をダーク外観で表示したときの macOS 標準の配色（背景 `textBackgroundColor`、文字 `labelColor`、リンク `linkColor`）。補助色は文字色の65%、ブロック背景は6%として、背景 `#1e1e1e` の上で単色に換算した値 |
| リボン | `ribbon` | `light` | 白地にピンクの波線と丸い傍点、レモンイエローの選択色 |
| リネン | `linen` | `light` | 生成りの背景にセージグリーンの差し色 |
| ローズバス | `rose-bath` | `dark` | 深いプラム、ローズピンク、シャンパンゴールド。[Rosé Pine の配色](https://rosepinetheme.com/palette/)を参考にしたテーマ |
| モード | `mode` | `dark` | 黒とチャコールグレーに淡いライラックのリンク色 |
| こたつ | `kotatsu` | `light` | 温かいクリーム色に朱色やみかん色 |
| 青凪 | `aonagi` | `light` | 青白い背景、淡い水色の引用・コード欄、濃い青のトピック |
| 8ビット | `eight-bit` | `dark` | 紺の背景にミントと黄色、角丸なしで太めの枠線 |
| 文机 | `bungo` | `light` | 生成りの紙に墨色と朱色、本文・トピック・引用に明朝体 |
| 夜の読書 | `night-reading` | `dark` | 青みがかった暗い背景に琥珀色のトピックや装飾。同梱サンプルと同じ配色 |

- 読み込むと一覧の末尾に追加し、そのテーマを適用します。
- 名前が既存のテーマと重なる場合は「名前 (2)」のように番号を付けます。読み込めるのは50件までです。
- 読み込んだテーマは、読み込んだ JSON の原文のまま localStorage の `poem-editor-themes-v2` に `[{ "id", "name", "source" }]` の形で保存します。起動時に検証し直し、壊れたものは捨てます。
- 「読み込んだテーマ」の一覧で削除できます。そのテーマを使っていた設定は、同じ `type` の組み込みテーマ（ライトはペーパー、ダークはミッドナイト）に戻ります。そのテーマの配色カスタマイズも消えます。
- 削除直後に表示される「元に戻す」で、一覧の同じ位置、使っていた設定、配色カスタマイズを復元します。ほかの操作をするか、ダイアログを閉じると使えなくなります。

## 設定

localStorage の `poem-editor-settings-v3` に保存します。

| キー | 既定値 | 内容 |
| --- | --- | --- |
| `colorTheme` | `"paper"` | アプリで使うテーマ |
| `colorCustomizations` | `{}` | テーマの id → 上書きする色（`colors` と同じキー） |
| `shapeCustomizations` | `{}` | テーマの id → 上書きする形（`shape` と同じキー） |
| `bodyFont` | システムフォント | 本文のフォント |
| `fontSize` | 15（11〜28 px） | 本文のフォントサイズ |
| `lineHeight` | 28（16〜56 px） | 本文の行の高さ |
| `wrapWidth` | 840（360〜1400 px） | 折り返し幅 |
| `headingFont` | 本文と同じ | トピックのフォント（タイトル行にも適用） |
| `headingSize` | 18（11〜40 px） | トピックのフォントサイズ |
| `headingHeight` | 28（16〜72 px） | トピックの行の高さ |
| `quoteFont` | 本文と同じ | 引用のフォント |
| `quoteHeight` | 24（16〜56 px） | 引用の行の高さ |
| `codeFont` | システム等幅フォント | コードブロック・インラインコードのフォント |
| `codeHeight` | 22（16〜56 px） | コードブロックの行の高さ |

- 設定ダイアログの色の項目（背景色、文字色、アクセント色、トピック・引用・コードブロックの色）は、**いま使っているテーマ**の配色カスタマイズとして保存します。テーマを切り替えると、そのテーマのカスタマイズが表示されます。「テーマの配色に戻す」で消せます。
- フォントは名前を1つ指定し、その後ろに既定のフォントを続けます。
- 範囲外の数値は丸めて範囲内に収めます。存在しないテーマを指す設定は既定値に戻します。
- トピックはルート行（階層0の文字行）とタイトル行に適用します。タイトルは文字色とフォントだけがトピックに従います。
- 引用・コードブロックの行の高さが本文より低い場合、本文との差の半分を、ブロックの先頭行と末尾行の内側の余白に足します。行間を詰めても、文字から背景の端までの見た目の余白は変わりません。

## 内部表現（CSS）

- 使っているテーマを、配色カスタマイズと既定値と合わせて、1枚のスタイルシート `<style id="poem-theme">` に変換します。`:root:root` に `color-scheme` とすべての色の CSS 変数を書き、`style.css` の既定値より優先させます。
- 文字装飾は、許可したプロパティだけを検証してから CSS にします。JSON の値がそのまま CSS に入ることはありません。フォント名は `JSON.stringify` で引用符に包みます。エディタ本体と設定ダイアログの表示例の両方に適用します。
- 文字組みの設定は `<html>` の `style` に CSS 変数（`--editor-font-size` など）として設定します。
- ウィンドウの外観にはテーマの `type`（`light` または `dark`）を `desktop.setAppearance` に渡します。

```css
:root:root {
  color-scheme: dark;
  --paper: #1b2029;
  --text: #e4e0d8;
  --editor-heading-text: #ffd9a8;
  --editor-quote-background: transparent;
  /* … */
}
:root .desktop #editor .note-strong, :root #editor .note-strong,
:root .desktop .settings-preview .note-strong, :root .settings-preview .note-strong {
  color: #ffd9a8; font-weight: 800;
}
```
