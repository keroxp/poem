import assert from "node:assert/strict";
import test from "node:test";
import { toMarkdown, toScrapbox } from "../src/export-text.ts";
import type { Row, Span } from "../src/note.ts";

const row = (text: string, style: Row["style"] = { kind: "text", depth: 0 }, spans: Span[] = []): Row => ({ text, style, spans });
const span = (mark: Span["mark"], from: number, to: number, value: Span["value"] = true): Span => ({ mark, from, to, value });

const sample: Row[] = [
  row("題"),
  row("平文と太字と斜体", undefined, [span("bold", 3, 4), span("italic", 6, 7)]),
  row("漢字と傍点", undefined, [span("ruby", 0, 2, "かんじ"), span("emphasis", 3, 5)]),
  row("引用", { kind: "quote", depth: 0 }),
  row("項目", { kind: "text", depth: 1 }),
  row("子", { kind: "text", depth: 2 }),
  row("番号", { kind: "text", depth: 1, number: 1 }),
  row("const a = 1", { kind: "code", depth: 0 }),
  row("リンク", undefined, [span("link", 0, 3, "https://example.com")]),
];

test("Markdown に変換する", () => {
  assert.equal(toMarkdown(sample), [
    "# 題",
    "",
    "平文と**太**字と*斜*体",
    "",
    "<ruby>漢字<rt>かんじ</rt></ruby>と<span style=\"text-emphasis: filled\">傍点</span>",
    "",
    "> 引用",
    "",
    "- 項目",
    "    - 子",
    "1. 番号",
    "",
    "```",
    "const a = 1",
    "```",
    "",
    "[リンク](https://example.com)",
    "",
  ].join("\n"));
});

test("Scrapbox に変換する", () => {
  assert.equal(toScrapbox(sample), [
    "題",
    "平文と[* 太]字と[/ 斜]体",
    "漢字《かんじ》と《《傍点》》",
    "> 引用",
    " 項目",
    "  子",
    " 1. 番号",
    "code:code",
    " const a = 1",
    "[リンク https://example.com]",
    "",
  ].join("\n"));
});

test("記法の文字を逃がす・保つ", () => {
  assert.equal(toMarkdown([row("t"), row("*星* と [角]"), row("# 先頭"), row("`", undefined, [span("code", 0, 1)])]),
    "# t\n\n\\*星\\* と \\[角\\]\n\n\\# 先頭\n\n`` ` ``\n");
  assert.equal(toScrapbox([row("t"), row("[角]")]), "t\n［角］\n");
});

test("隣り合う同じ装飾は1つにまとめる", () => {
  const rows = [row("t"), row("ab", undefined, [span("bold", 0, 1), span("bold", 1, 2), span("italic", 1, 2)])];
  assert.equal(toMarkdown(rows), "# t\n\n**a*b***\n");
  assert.equal(toScrapbox(rows), "t\n[* a][*/ b]\n");
});

test("前後の空白は記号の外へ出す", () => {
  assert.equal(toMarkdown([row("t"), row("a b c", undefined, [span("bold", 1, 4)])]), "# t\n\na **b** c\n");
});

test("ルビとリンクは装飾の境目で分けない", () => {
  const ruby = [row("t"), row("漢字", undefined, [span("ruby", 0, 2, "かんじ"), span("bold", 0, 1)])];
  assert.equal(toMarkdown(ruby), "# t\n\n<ruby>**漢**字<rt>かんじ</rt></ruby>\n");
  assert.equal(toScrapbox(ruby), "t\n｜[* 漢]字《かんじ》\n");
  const link = [row("t"), row("リンク", undefined, [span("link", 0, 3, "https://e.com"), span("bold", 0, 1)])];
  assert.equal(toMarkdown(link), "# t\n\n[**リ**ンク](https://e.com)\n");
  assert.equal(toScrapbox(link), "t\n[リンク https://e.com]\n");
});

test("Markdown で記法に読まれる行頭と画像を逃がす", () => {
  const md = toMarkdown([row("t"), row("---"), row("    四つ"), row("見て!", undefined, []),
    row("!リンク", undefined, [span("link", 1, 4, "https://e.com")]), row("# 見出し", { kind: "quote", depth: 0 })]);
  assert.equal(md, "# t\n\n\\---\n\n&#32;&#32;&#32;&#32;四つ\n\n見て!\n\n!\\[リンク\\]\n\n> \\# 見出し\n".replace("!\\[リンク\\]", "\\![リンク](https://e.com)").replace("!\\[", "!["));
});

test("番号付きの項目の下のコードは中身の位置にそろえ、行末の空白を保つ", () => {
  const md = toMarkdown([row("t"), row("項目", { kind: "text", depth: 1, number: 1 }), row("x  ", { kind: "code", depth: 1 })]);
  assert.equal(md, "# t\n\n1. 項目\n   ```\n   x  \n   ```\n");
});

test("Scrapbox のコードの後に深い行が続くときは空行で区切る", () => {
  assert.equal(toScrapbox([row("t"), row("x", { kind: "code", depth: 0 }), row("項目", { kind: "text", depth: 1 })]),
    "t\ncode:code\n x\n\n 項目\n");
  assert.equal(toScrapbox([row("t"), row("> 引用でない")]), "t\n　> 引用でない\n");
});

test("メモ間のリンクは Markdown では文字だけ、Scrapbox ではメモのリンクにする", () => {
  const rows = [row("t"), row("ページ", undefined, [span("link", 0, 3, "poem://page?title=%E9%A1%8C")])];
  assert.equal(toMarkdown(rows), "# t\n\nページ\n");
  assert.equal(toScrapbox(rows), "t\n[題]\n");
});

test("見出しを Markdown と Scrapbox に変換する", () => {
  const rows: Row[] = [row("題"), row("一", { kind: "heading", depth: 0, level: 1 }), row("本文"), row("三", { kind: "heading", depth: 0, level: 3 })];
  assert.equal(toMarkdown(rows), "# 題\n\n## 一\n\n本文\n\n#### 三\n");
  assert.equal(toScrapbox(rows), "題\n[*** 一]\n本文\n[* 三]\n");
});

test("コードブロックの言語は Markdown では囲みの開きに、Scrapbox では拡張子にして書き出す", () => {
  const rows = [row("t"),
    row("const x = 1", { kind: "code", depth: 0, lang: "javascript" }),
    row(""),
    row("print(1)", { kind: "code", depth: 0, lang: "python" }),
    row(""),
    row("SELECT 1", { kind: "code", depth: 0, lang: "sql" }),
    row(""),
    row("plain", { kind: "code", depth: 0, lang: "plaintext" })];
  assert.equal(toMarkdown(rows), "# t\n\n```javascript\nconst x = 1\n```\n\n```python\nprint(1)\n```\n\n```sql\nSELECT 1\n```\n\n```plaintext\nplain\n```\n");
  assert.equal(toScrapbox(rows), "t\ncode:js\n const x = 1\n\ncode:py\n print(1)\n\ncode:sql\n SELECT 1\n\ncode:code\n plain\n");
});
