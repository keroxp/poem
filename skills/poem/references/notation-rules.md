# `notation-rules.json` 仕様

`<userData>/notation-rules.json` は、表記ゆれ・誤字を検出する校正ルールの一覧です。

## 形式

```json
{
  "version": 1,
  "rules": [
    { "actual": "シュミレーション", "replacement": "シミュレーション" },
    { "actual": "こんにちわ", "replacement": "こんにちは" }
  ]
}
```

- 書き出しの正規形は `{ "version": 1, "rules": [...] }` です。読み込み時はトップレベル配列 `[{ "actual": "...", "replacement": "..." }]` も受け付けます。
- 同じ `actual` が重複している場合は、後ろに書かれたルールが優先されます。

## 制約（違反したルールは無視され、`settings-status.json` にエラーが記録されます）

- **件数上限**: 最大 `5000` 件
- **文字数上限**: `actual`・`replacement` ともに前後空白を除き 1〜`64` 文字
- **改行禁止**: `actual`・`replacement` に改行文字（`\r`, `\n`）を含めない
- **自己包含の禁止（重要）**: **`replacement` の中に `actual` を部分文字列として含めてはならない**
  - 例（NG）: `{ "actual": "サーバ", "replacement": "サーバー" }` — 置換しても「サーバー」の中に「サーバ」が残り続けるためエラーになる
  - 例（OK）: `{ "actual": "シュミレーション", "replacement": "シミュレーション" }`
- **文字化け禁止**: Unicode 置換文字（`U+FFFD`）を含めない
