# `settings.json` 仕様

`<userData>/settings.json` は、エディタの見た目・文字組み・ウィンドウ背景・壁紙表示設定をまとめた JSON です。省略したキーは既定値で補完されます。

## 全体構造

```json
{
  "version": 1,
  "editor": {
    "colorTheme": "paper",
    "colorCustomizations": {},
    "shapeCustomizations": {},
    "bodyFont": "",
    "fontSize": 15,
    "lineHeight": 28,
    "wrapWidth": 840,
    "headingFont": "",
    "headingSize": 18,
    "headingHeight": 28,
    "quoteFont": "",
    "quoteHeight": 24,
    "codeFont": "",
    "codeHeight": 22
  },
  "window": {
    "transparency": 20,
    "fade": {
      "easing": "ease",
      "duration": 400
    }
  },
  "wallpaper": {
    "enabled": true,
    "layouts": {},
    "slideshow": {
      "enabled": false,
      "interval": 5,
      "unit": "minutes",
      "order": "sequential"
    }
  }
}
```

## `editor`

### テーマ選択とカスタマイズ

| キー | 型 | 既定値 | 内容 |
| --- | --- | --- | --- |
| `colorTheme` | `string` | `"paper"` | 組み込みテーマ ID またはユーザーテーマ ID（`themes/<slug>.json` は `"user:<slug>"`） |
| `colorCustomizations` | `Record<themeId, Record<colorKey, color>>` | `{}` | テーマごとの色上書き。使える色キーと色形式は `theme.md` を参照 |
| `shapeCustomizations` | `Record<themeId, Record<shapeKey, number>>` | `{}` | テーマごとの角丸・余白・枠線の上書き。使えるキーと範囲は `theme.md` を参照 |

### 組み込みテーマ ID 一覧

| ID | 名前 | `type` |
| --- | --- | --- |
| `paper` | ペーパー | `light` |
| `sepia` | セピア | `light` |
| `midnight` | ミッドナイト | `dark` |
| `dark` | ダーク | `dark` |
| `ribbon` | リボン | `light` |
| `linen` | リネン | `light` |
| `rose-bath` | ローズバス | `dark` |
| `mode` | モード | `dark` |
| `kotatsu` | こたつ | `light` |
| `aonagi` | 青凪 | `light` |
| `eight-bit` | 8ビット | `dark` |
| `bungo` | 文机 | `light` |
| `night-reading` | 夜の読書 | `dark` |

### 文字組み

| キー | 型 | 既定値 | 範囲 | 用途 |
| --- | --- | --- | --- | --- |
| `bodyFont` | `string` | `""` | 文字列 | 本文のフォント名（空文字でテーマ既定 / システムフォント） |
| `fontSize` | `number` | `15` | 11〜28 | 本文のフォントサイズ（px） |
| `lineHeight` | `number` | `28` | 16〜56 | 本文の行の高さ（px） |
| `wrapWidth` | `number` | `840` | 360〜1400 | 本文の折り返し幅（px） |
| `headingFont` | `string` | `""` | 文字列 | 見出し（トピック・タイトル）のフォント名 |
| `headingSize` | `number` | `18` | 11〜40 | 見出しのフォントサイズ（px） |
| `headingHeight` | `number` | `28` | 16〜72 | 見出しの行の高さ（px） |
| `quoteFont` | `string` | `""` | 文字列 | 引用のフォント名 |
| `quoteHeight` | `number` | `24` | 16〜56 | 引用の行の高さ（px） |
| `codeFont` | `string` | `""` | 文字列 | コードブロック・インラインコードのフォント名 |
| `codeHeight` | `number` | `22` | 16〜56 | コードブロックの行の高さ（px） |

## `window`

| キー | 型 | 既定値 | 範囲・値 | 用途 |
| --- | --- | --- | --- | --- |
| `transparency` | `number` | `20` | 0〜100 | 壁紙表示時のパネル透過度（%） |
| `fade.easing` | `string` | `"ease"` | `"ease"` または `"ease-in-out"` | 背景切り替えフェードのイージング |
| `fade.duration` | `number` | `400` | 100〜2000（100刻み） | 背景切り替えフェード時間（ms） |

## `wallpaper`

| キー | 型 | 既定値 | 範囲・値 | 用途 |
| --- | --- | --- | --- | --- |
| `enabled` | `boolean` | `true` | `true` / `false` | 壁紙表示のオン・オフ |
| `layouts` | `Record<uuid, { fit, x, y }>` | `{}` | `fit`: `"cover" \| "contain"`, `x`/`y`: 0〜100 | 壁紙ごとの表示位置・フィット方法 |
| `slideshow.enabled` | `boolean` | `false` | `true` / `false` | スライドショーのオン・オフ |
| `slideshow.unit` | `string` | `"minutes"` | `"seconds"` または `"minutes"` | 切り替え間隔の単位 |
| `slideshow.interval` | `number` | `5` | `seconds`: 5〜3600 / `minutes`: 1〜1440 | 切り替え間隔 |
| `slideshow.order` | `string` | `"sequential"` | `"sequential"` または `"random"` | 切り替え順序 |
