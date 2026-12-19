---
name: poem-settings
description: Poem（Electron版デスクトップ文章エディタ）の設定をJSONファイル経由で安全に変更・検証するスキル。テーマの作成・切替、配色・角丸・余白のカスタマイズ、フォント・文字サイズ・行間・折り返し幅の調整、ウィンドウ背景の透過度やスライドショー設定、キーボードショートカットの変更、校正ルールの追加・編集を行うときに使用する。メモ本文（Notes/*.poem）の編集には使用しない。
---

# Poem 設定変更スキル

Poem は設定をすべて UTF-8 の JSON ファイルとして保存しており、ファイルが更新されると再起動なしで即座に検証・反映されます。

## 対象外（触らないこと）

- `Notes/` 配下の `.poem` ファイル（本文編集はこのスキルの対象外）
- `wallpaper/` 配下の画像バイナリおよび `current.json`
- `settings-status.json`（Poem が自動生成する読み取り専用の検証結果ファイル）

## 1. 設定フォルダ（userData）の特定

OS と実行形態に応じて、以下のフォルダにファイルが配置されています。

| 環境 | 設定フォルダ（`<userData>`） |
| --- | --- |
| macOS（通常版） | `~/Library/Application Support/Poem/` |
| macOS（ワークツリー開発版） | `~/Library/Application Support/Poem Worktrees/<ID>/` |
| Windows | `%APPDATA%\Poem\` |
| Linux | `~/.config/Poem/` |

管理対象ファイル：

```text
<userData>/
├── settings.json           # テーマ選択・配色/形カスタマイズ・文字組み・ウィンドウ背景・壁紙表示設定
├── themes/                 # ユーザーテーマ（1テーマ = 1 .json ファイル）
│   └── <slug>.json
├── keybindings.json        # キーボードショートカット上書き
├── notation-rules.json     # 校正ルール一覧
└── settings-status.json    # 検証結果（自動生成・読み取り専用）
```

## 2. 安全な編集手順（必ず守ること）

1. **現状を読む**: 編集前に必ず対象の JSON ファイルと `settings-status.json` を読み、既存の設定を消さないようにする。
2. **仕様を確認する**: 変更内容に応じて対応するリファレンスを読む。
   - エディタ見た目・文字組み・背景・壁紙設定: `references/settings.md`
   - カスタムテーマ JSON の作成・編集: `references/theme.md`（雛形: `references/examples/theme.json`）
   - キーボードショートカット: `references/keybindings.md`
   - 校正ルール: `references/notation-rules.md`
3. **JSON を書き換える**: 有効な UTF-8 JSON（2スペースインデント、末尾改行）として保存する。
4. **検証結果を確認する**: Poem が起動中であれば 200ms ほど待ってから `settings-status.json` を読み込み、`ok: true` になっているか確認する。`ok: false` の場合は `files` 内の `problems` を読んで修正し、再確認する。

## 3. よくあるタスク別レシピ

### 新しいテーマを作って適用する
1. `references/theme.md` の仕様に従い、`<userData>/themes/<slug>.json` を作成する（例: `themes/matcha.json`）。
   - `format: "poem-theme"`, `version: 1`, `type: "light" | "dark"` は必須。
   - 任意の CSS は書けない。許可されたキーと値のみを使う。
2. `<userData>/settings.json` の `editor.colorTheme` を `"user:<slug>"`（例: `"user:matcha"`）に変更する。
3. `settings-status.json` で `files.themes["<slug>.json"].ok === true` と `files["settings.json"].ok === true` を確認する。

### 既存テーマの配色や角丸だけ微調整する
- `<userData>/settings.json` の `editor.colorCustomizations["<themeId>"]` や `editor.shapeCustomizations["<themeId>"]` を編集する。

### 文字組み（フォント・文字サイズ・行間・折り返し幅）を変える
- `<userData>/settings.json` の `editor` 内（`bodyFont`, `fontSize`, `lineHeight`, `wrapWidth`, `headingFont`, `headingSize`, `headingHeight`, `quoteFont`, `quoteHeight`, `codeFont`, `codeHeight`）を範囲内の値で更新する。

### キーボードショートカットを変更する
- `references/keybindings.md` でコマンド ID と予約キーを確認し、`<userData>/keybindings.json` に `{ "<commandId>": ["Mod-Shift-x"] }` の形式で書く。割り当て解除は `[]`。

### 校正ルールを追加・整理する
- `references/notation-rules.md` の制約（特に **`replacement` に `actual` を含めてはならない** 点）を守り、`<userData>/notation-rules.json` の `rules` 配列を更新する。

## 4. MCP サーバー経由で操作する（stdio）

Poem アプリには stdio 型 MCP サーバー（`Resources/mcp/server.cjs`）も同梱されています。ローカルファイル編集ツールを持たないクライアント（Claude Desktop 等）からでも、`ELECTRON_RUN_AS_NODE=1` を付けて Poem 実行ファイル経由で起動できます（Node.js の事前インストール不要）。

macOS 通常版の設定例：

```json
{
  "mcpServers": {
    "poem-settings": {
      "command": "/Applications/Poem.app/Contents/MacOS/Poem",
      "args": ["/Applications/Poem.app/Contents/Resources/mcp/server.cjs"],
      "env": {
        "ELECTRON_RUN_AS_NODE": "1"
      }
    }
  }
}
```

ワークツリー版など通常版以外の保存先を対象にする場合は、`env` に `"POEM_USER_DATA": "<userDataのパス>"` を追加します。

