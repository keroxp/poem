# `keybindings.json` 仕様

`<userData>/keybindings.json` は、既定のキーボードショートカットを上書きする JSON オブジェクトです。既定値と異なるコマンドのみ記述します。

```json
{
  "strike": ["Mod-Shift-x"],
  "heading-1": ["Mod-1"],
  "heading-2": ["Mod-2"],
  "heading-3": ["Mod-3"]
}
```

## キー表記（CodeMirror 形式）

- 修飾キーはハイフン区切りで前置します: `Mod`（macOS では `⌘`、Windows/Linux では `Ctrl`）、`Ctrl`、`Alt`（macOS では `⌥`）、`Shift`、`Meta`。
- 複数キーを割り当てる場合は配列に並べます。空配列 `[]` を指定するとそのコマンドのショートカットを解除します。
- 例: `"Mod-Shift-e"`, `"Alt-ArrowUp"`, `"Mod-\\"`, `"Ctrl-Alt-c"`。

## 予約キー（割り当て不可）

以下のキーはエディタ・OS の固定操作として予約されているため、どのコマンドにも割り当てできません。

`Mod-z`, `Mod-Shift-z`, `Mod-y`, `Mod-x`, `Mod-c`, `Mod-v`, `Mod-a`, `Mod-f`, `Mod-Alt-f`, `Mod-g`, `Mod-Shift-g`, `Mod-Enter`, `Mod-q`, `Mod-w`

## コマンド ID 一覧

### ブロック

| コマンド ID | 説明 | 既定キー |
| --- | --- | --- |
| `indent` | インデントを深くする | `Mod-]`, `Ctrl-ArrowRight` |
| `outdent` | インデントを浅くする | `Mod-[`, `Ctrl-ArrowLeft` |
| `move-up` | ブロックを上へ移動 | `Alt-ArrowUp`, `Ctrl-ArrowUp` |
| `move-down` | ブロックを下へ移動 | `Alt-ArrowDown`, `Ctrl-ArrowDown` |
| `duplicate-up` | ブロックを上に複製 | `Alt-Shift-ArrowUp` |
| `duplicate` | ブロックを下に複製 | `Alt-Shift-ArrowDown` |
| `kind` | 種類を切り替える | `Alt-Tab` |
| `kind-back` | 種類を逆順に切り替える | `Alt-Shift-Tab` |
| `insert-code` | コードブロックを挿入 | `Ctrl-Meta-c`, `Ctrl-Alt-c` |
| `code` | コードブロックを切り替える | （なし） |
| `quote` | 引用を切り替える | （なし） |
| `heading-1` | 見出し1を切り替える | （なし） |
| `heading-2` | 見出し2を切り替える | （なし） |
| `heading-3` | 見出し3を切り替える | （なし） |
| `bullet-list` | 箇条書きを切り替える | （なし） |
| `numbered-list` | 番号付きリストを切り替える | （なし） |
| `toggle-prose` | アウトライン・文章モードを切り替える | `Mod-p` |

### 文字装飾

| コマンド ID | 説明 | 既定キー |
| --- | --- | --- |
| `bold` | 太字 | `Mod-b` |
| `italic` | 斜体 | `Mod-i` |
| `underline` | 下線 | `Mod-u` |
| `emphasis` | 傍点 | `Mod-Shift-e` |
| `ruby` | ルビを編集 | `Mod-Shift-r` |
| `strike` | 取り消し線 | （なし） |
| `inline-code` | インラインコード | `Mod-e` |
| `link` | リンクを編集 | `Mod-k` |

### 選択

| コマンド ID | 説明 | 既定キー |
| --- | --- | --- |
| `grow` | 単語を選択・広げる | `Mod-d` |
| `grow-back` | 単語の選択を縮める | `Mod-Shift-d` |
| `line` | 行を選択・広げる | `Mod-l` |
| `line-back` | 行の選択を縮める | `Mod-Shift-l` |
| `all-matches` | すべての一致を選択 | （なし） |

### 表示

| コマンド ID | 説明 | 既定キー |
| --- | --- | --- |
| `sidebar-left` | 左サイドバーを開閉 | `Mod-Shift-s` |
| `sidebar-right` | 右サイドバーを開閉 | `Mod-Shift-b` |
| `bottom-panel` | 下パネルを開閉 | `Mod-j` |
| `split-right` | エディタを右に分割 | `Mod-\` |
| `split-down` | エディタを下に分割 | `Mod-Shift-\` |
| `format-bar` | 文字装飾バーを開閉 | （なし） |
| `backdrop` | 背景を切り替える | `Mod-Alt-b` |
| `backdrop-next` | 次の背景に切り替える | （なし） |
| `backdrop-prev` | 前の背景に切り替える | （なし） |
