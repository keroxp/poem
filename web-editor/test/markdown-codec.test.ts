import assert from "node:assert/strict";
import test from "node:test";
import { createModel } from "../src/doc-sync.ts";
import { parseMarkdownInline, parseMarkdownToNote, serializeRowsToMarkdown, serializeStateToMarkdown } from "../src/markdown-codec.ts";

test("Markdown を見出し記号や装飾記号のない Poem の Row[] に変換し、整合性を保って書き戻せる", () => {
  const input = [
    "---",
    "title: サンプル",
    "draft: true",
    "---",
    "",
    "# タイトル行",
    "",
    "## 第1章",
    "",
    "平文と**太字**と*斜体*と~~取消~~と`code`と[Poem](https://example.com)とfoo_bar_baz",
    "",
    "漢字《かんじ》と<u>下線</u>と<span style=\"text-emphasis: filled\">傍点</span>",
    "",
    "- 階層1",
    "  - 階層2",
    "  - [ ] タスク項目",
    "1. 番号1",
    "2. 番号2",
    "",
    "> 引用1",
    ">",
    "> 引用2",
    "",
    "```ts",
    "const x = 1;",
    "```",
    "",
    "---",
    "",
    "| 項目 | 状態 |",
    "| --- | --- |",
    "| Frontmatter | 保持 |",
    "",
  ].join("\n");

  const parsed = parseMarkdownToNote(input);
  assert.equal(parsed.meta.frontmatter, "---\ntitle: サンプル\ndraft: true\n---");
  // タイトル行と本文の見出しに # 記号は残らない。
  assert.equal(parsed.rows[0]!.text, "タイトル行");
  assert.equal(parsed.rows[2]!.text, "第1章");
  assert.deepEqual(parsed.rows[2]!.style, { kind: "heading", depth: 0, level: 1 });
  // 本文行に ** や * などの記号は残らない。
  assert.equal(parsed.rows[4]!.text, "平文と太字と斜体と取消とcodeとPoemとfoo_bar_baz");
  const marks = parsed.rows[4]!.spans!.map(s => [s.mark, parsed.rows[4]!.text.slice(s.from, s.to), s.value]);
  assert.deepEqual(marks, [
    ["bold", "太字", true],
    ["italic", "斜体", true],
    ["strike", "取消", true],
    ["code", "code", true],
    ["link", "Poem", "https://example.com/"],
  ]);
  // リストの 2 空白ネストが depth 1 / 2 になる。
  const list1 = parsed.rows.find(r => r.text === "階層1")!;
  const list2 = parsed.rows.find(r => r.text === "階層2")!;
  const task = parsed.rows.find(r => r.text === "[ ] タスク項目")!;
  assert.equal(list1.style?.depth, 1);
  assert.equal(list2.style?.depth, 2);
  assert.equal(task.style?.depth, 2);

  // CodeMirror モデルを通して書き戻す。
  const model = createModel(parsed.rows, "prose");
  const output = serializeStateToMarkdown(model, parsed.meta);
  assert.equal(output, [
    "---",
    "title: サンプル",
    "draft: true",
    "---",
    "",
    "# タイトル行",
    "",
    "## 第1章",
    "",
    "平文と**太字**と*斜体*と~~取消~~と`code`と[Poem](https://example.com/)とfoo\\_bar\\_baz",
    "",
    "漢字《かんじ》と<u>下線</u>と<span style=\"text-emphasis: filled\">傍点</span>",
    "",
    "- 階層1",
    "    - 階層2",
    "    - [ ] タスク項目",
    "1. 番号1",
    "2. 番号2",
    "",
    "> 引用1",
    ">",
    "> 引用2",
    "",
    "```ts",
    "const x = 1;",
    "```",
    "",
    "---",
    "",
    "| 項目 | 状態 |",
    "| --- | --- |",
    "| Frontmatter | 保持 |",
    "",
  ].join("\n"));

  // 再読み込みしても同じ Row 構造になる(冪等性)。
  const reparsed = parseMarkdownToNote(output);
  assert.equal(serializeRowsToMarkdown(reparsed.rows, reparsed.meta), output);
});

test("先頭に # タイトルがない Markdown は空タイトルで開き、保存時に不要な # を出さない", () => {
  const parsed = parseMarkdownToNote("## 見出しから始まる\n\n本文です。\n");
  assert.equal(parsed.rows[0]!.text, "");
  assert.equal(parsed.rows[1]!.text, "見出しから始まる");
  assert.deepEqual(parsed.rows[1]!.style, { kind: "heading", depth: 0, level: 1 });
  assert.equal(serializeRowsToMarkdown(parsed.rows, parsed.meta), "## 見出しから始まる\n\n本文です。\n");
});

test("ルビ(<ruby>・青空記法)・入れ子装飾・画像記法・リスト内コードブロックを扱う", () => {
  const inline = parseMarkdownInline("<ruby>**漢**字<rt>かんじ</rt></ruby>と｜カタカナ《よみ》と![図](https://example.com/a.png)");
  assert.equal(inline.text, "漢字とカタカナと![図](https://example.com/a.png)");
  assert.ok(inline.spans.some(s => s.mark === "ruby" && s.value === "かんじ" && inline.text.slice(s.from, s.to) === "漢字"));
  assert.ok(inline.spans.some(s => s.mark === "bold" && inline.text.slice(s.from, s.to) === "漢"));
  assert.ok(inline.spans.some(s => s.mark === "ruby" && s.value === "よみ" && inline.text.slice(s.from, s.to) === "カタカナ"));

  const withCode = parseMarkdownToNote([
    "# テスト",
    "",
    "- 項目",
    "  ```js",
    "  alert(1);",
    "  ```",
    "",
    "![図](https://example.com/a.png)",
    "",
  ].join("\n"));
  const codeRow = withCode.rows.find(r => r.style?.kind === "code")!;
  assert.equal(codeRow.text, "alert(1);");
  assert.equal(codeRow.style?.depth, 1);
  assert.equal(codeRow.style?.lang, "js");
  const out = serializeRowsToMarkdown(withCode.rows, withCode.meta);
  assert.ok(out.includes("![図](https://example.com/a.png)"), "画像記法が壊れない");
  assert.ok(out.includes("  ```js\n  alert(1);\n  ```"), "リスト内コードブロックが保たれる");
});

test("アンダースコアを含む画像URL・相対リンク・太字と斜体の重なり・連続コードブロックが壊れない", () => {
  // 1. アンダースコアを含む画像 URL と相対・アンカーリンク
  const linksMd = [
    "# リンクと画像",
    "",
    "![図1](images/fig_01.png) と [設計ガイド](DESIGN.md) と [見出し](#section_1) と **太字**",
    "",
  ].join("\n");
  const parsedLinks = parseMarkdownToNote(linksMd);
  const outLinks = serializeRowsToMarkdown(parsedLinks.rows, parsedLinks.meta);
  assert.equal(outLinks, linksMd);
  // 2回目の往復でもエスケープが増殖しない。
  const reparsedLinks = parseMarkdownToNote(outLinks);
  assert.equal(serializeRowsToMarkdown(reparsedLinks.rows, reparsedLinks.meta), linksMd);

  // 2. 太字と斜体の部分重なり (**a*b*** および *italic **bold** inside*)
  const overlap1 = parseMarkdownInline("**a*b***");
  assert.equal(overlap1.text, "ab");
  assert.ok(overlap1.spans.some(s => s.mark === "bold" && s.from === 0 && s.to === 2));
  assert.ok(overlap1.spans.some(s => s.mark === "italic" && s.from === 1 && s.to === 2));
  assert.equal(serializeRowsToMarkdown([{ text: "t" }, { text: overlap1.text, spans: overlap1.spans }]), "# t\n**a*b***\n");

  const overlap2 = parseMarkdownInline("*italic **bold** inside*");
  assert.equal(overlap2.text, "italic bold inside");
  assert.ok(overlap2.spans.some(s => s.mark === "italic" && s.from === 0 && s.to === 18));
  assert.ok(overlap2.spans.some(s => s.mark === "bold" && s.from === 7 && s.to === 11));

  // 3. 連続する異なる言語のコードブロックが結合されない。
  const multiCode = [
    "# コード",
    "",
    "```js",
    "const a = 1;",
    "```",
    "",
    "```py",
    "x = 2",
    "```",
    "",
  ].join("\n");
  const parsedCode = parseMarkdownToNote(multiCode);
  assert.equal(serializeRowsToMarkdown(parsedCode.rows, parsedCode.meta), multiCode);
});

test("空行・末尾改行・強制改行をモデル経由の保存と再読込で維持する", () => {
  for (const input of [
    "", "\n", "\n\n", "本文", "本文\n", "# 題", "# 題\n", "#\n本文",
    "一行目\n二行目\n\n\n三行目", "\n\n本文\n\n\n", "\n# 題\n本文\n\n",
    "空白2つ  \n続き\\\n次の行\n", "A\\\\\nB\\\\\\\nC\n", "A\n  \n\t\nB",
    "---\ntitle: test\n---", "---\ntitle: test\n---\n\n\n# 題\n本文",
    "---\ntitle: test\n---\n本文\n\n", "題\n===\n見出し\n---\n本文",
    "# 題\n## 小見出し\n本文\n- リスト\n\n- 次\n> 引用\n> 続き\n>\n> 次\n終わり",
    "| A | B |\n| --- | --- |\n| 1 | 2 |\n\n| C | D |",
    "本文\n~~~js\n\ncode\n\n~~~\n~~~js\n~~~\n次の行", "```\n\n```", "```\n未閉鎖",
  ]) {
    for (const eol of ["\n", "\r\n"]) {
      const source = input.replaceAll("\n", eol);
      const parsed = parseMarkdownToNote(source);
      const model = createModel(parsed.rows, "prose");
      const saved = serializeStateToMarkdown(model, parsed.meta);
      assert.equal(saved, source);
      assert.deepEqual(parseMarkdownToNote(saved).rows, parsed.rows);
    }
  }
});

test("Markdown の相対リンクとアンカーは表示文字を編集しても元のリンク先を保つ", () => {
  const source = "- [change-views](../change-views/SKILL.md) と [目次](#index) と [資料](<docs/参考 資料.md>)";
  const { rows, meta } = parseMarkdownToNote(source);
  assert.equal(rows[1]!.text, "change-views と 目次 と 資料");
  assert.deepEqual(rows[1]!.spans!.map(s => [s.mark, s.value]), [
    ["link", "../change-views/SKILL.md"], ["link", "#index"], ["link", "docs/参考 資料.md"],
  ]);
  const model = createModel(rows, "prose");
  assert.equal(serializeStateToMarkdown(model, meta), source);
  const edited = model.update({ changes: { from: 2, insert: "X" } }).state;
  assert.equal(serializeStateToMarkdown(edited, meta), source.replace("[change", "[cXhange"));
  for (const raw of ["[x](javascript:alert(1))", "[x](file:///tmp/doc)", "[x](//host/path)", "![画像](../image.png)"]) {
    assert.equal(parseMarkdownInline(raw).text, raw);
  }
});
