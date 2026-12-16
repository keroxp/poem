import assert from "node:assert/strict";
import test from "node:test";
import type { Row } from "../src/note.ts";
import { NoteFormatError, parseNote, serializeInline, serializeNote } from "../src/note-format.ts";

const head = "<!-- poem 1\nmode: outline\n-->\n";
const doc = (title: string, rows: Row[]) => ({ header: [["mode", "outline"]] as [string, string][], title, rows });
const text = (depth = 0, kind = "text", number?: number) => number === undefined ? { kind, depth } : { kind, depth, number };

function roundTrip(rows: Row[], title = "題") {
  const source = serializeNote(doc(title, rows));
  const parsed = parseNote(source);
  assert.equal(parsed.title, title);
  assert.equal(serializeNote(parsed), source, "書き出しは正規形のまま変わらない");
  return { source, rows: parsed.rows };
}

test("the example in NOTE_FORMAT.md parses and is canonical", () => {
  const source = [
    "<!-- poem 1", "mode: outline", "-->", "# 夏の夕暮れ",
    "　いつもより*少し早く*家を出た。",
    "{昨晩|ゆうべ}の==かたち==が、まだ**残って**いる。",
    "> 引用した一節。",
    "1999\\. 年のことだ。",
    "",
    "- 階層1の行",
    "    - 階層2の行",
    "    - > 階層2の引用",
    "1. 番号付きの行（階層1）",
    "2. ++下線++と~~取り消し線~~",
    "    ```", "    const x = 1", "    ```",
    "[公式サイト](https://example.com)と[https://example.org]()。",
    "\\- ハイフンで始まる地の文", "",
  ].join("\n");
  const parsed = parseNote(source);
  assert.equal(parsed.title, "夏の夕暮れ");
  assert.equal(parsed.eol, "\n");
  assert.deepEqual(parsed.rows.map(row => [row.text, row.style]), [
    ["　いつもより少し早く家を出た。", text()],
    ["昨晩のかたちが、まだ残っている。", text()],
    ["引用した一節。", text(0, "quote")],
    ["1999. 年のことだ。", text()],
    ["", text()],
    ["階層1の行", text(1)],
    ["階層2の行", text(2)],
    ["階層2の引用", text(2, "quote")],
    ["番号付きの行（階層1）", text(1, "text", 1)],
    ["下線と取り消し線", text(1, "text", 2)],
    ["const x = 1", text(1, "code")],
    ["公式サイトとhttps://example.org。", text()],
    ["- ハイフンで始まる地の文", text()],
  ]);
  assert.deepEqual(parsed.rows[1]!.spans, [
    { mark: "ruby", from: 0, to: 2, value: "ゆうべ" },
    { mark: "emphasis", from: 3, to: 6, value: true },
    { mark: "bold", from: 10, to: 13, value: true },
  ]);
  assert.deepEqual(parsed.rows[11]!.spans, [
    { mark: "link", from: 0, to: 5, value: "https://example.com/" },
    { mark: "link", from: 6, to: 25, value: false },
  ]);
  assert.equal(serializeNote(parsed).replace("https://example.com/", "https://example.com"), source);
});

test("toggles may overlap, and every formatting mark survives a round trip", () => {
  const { source, rows } = roundTrip([{ text: "太字両方斜体", spans: [
    { mark: "bold", from: 0, to: 4, value: true },
    { mark: "italic", from: 2, to: 6, value: true },
    { mark: "strike", from: 0, to: 1, value: true },
    { mark: "underline", from: 1, to: 2, value: true },
    { mark: "emphasis", from: 2, to: 3, value: true },
    { mark: "code", from: 3, to: 4, value: true },
  ] }]);
  assert.equal(source, head + "# 題\n~~**太~~++字++==*両==`方`**斜体*\n");
  assert.equal(rows[0]!.spans!.length, 6);
});

test("ruby and links nest either way, and crossing links are split at ruby edges", () => {
  const link = "https://example.com/";
  const { source, rows } = roundTrip([
    { text: "東京駅前", spans: [{ mark: "ruby", from: 0, to: 3, value: "とうきょうえき" }, { mark: "link", from: 1, to: 4, value: link }] },
    { text: "東京", spans: [{ mark: "ruby", from: 0, to: 2, value: "とうきょう" }, { mark: "link", from: 0, to: 2, value: link }] },
  ]);
  assert.equal(source, head + `# 題\n{東[京駅](${link})|とうきょうえき}[前](${link})\n[{東京|とうきょう}](${link})\n`);
  assert.deepEqual(rows[0]!.spans, [
    { mark: "ruby", from: 0, to: 3, value: "とうきょうえき" },
    { mark: "link", from: 1, to: 4, value: link },
  ]);
});

test("reserved characters are escaped only where they would be misread", () => {
  const { source, rows } = roundTrip([
    { text: "a*b`c{d[e\\f<g" },
    { text: "1+1=2 ~ ++ == ~~" },
    { text: "|}] は普通の文字" },
    { text: "x", spans: [{ mark: "ruby", from: 0, to: 1, value: "a}b\\c" }] },
    { text: "|]", spans: [{ mark: "ruby", from: 0, to: 2, value: "r" }] },
    { text: "a", spans: [{ mark: "link", from: 0, to: 1, value: "https://example.com/(x)" }] },
    { text: "!a", spans: [{ mark: "link", from: 1, to: 2, value: false }] },
  ]);
  assert.equal(source, head + [
    "# 題",
    "a\\*b\\`c\\{d\\[e\\\\f\\<g",
    "1+1=2 ~ \\++ \\== \\~~",
    "|}] は普通の文字",
    "{x|a\\}b\\\\c}",
    "{\\|]|r}",
    "[a](https://example.com/\\(x\\))",
    "\\![a]()", "",
  ].join("\n"));
  assert.equal(rows[1]!.text, "1+1=2 ~ ++ == ~~");
});

test("the start of a row is escaped so it never reads as Markdown structure", () => {
  const starts = ["- x", "-x", "+x", "=x", "_x", "#x", ">x", " x", "\tx", "12. x", "3) x", "12.", "1999年"];
  const { source } = roundTrip(starts.map(value => ({ text: value })));
  assert.deepEqual(source.split("\n").slice(4, -1), [
    "\\- x", "\\-x", "\\+x", "\\=x", "\\_x", "\\#x", "\\>x", "\\ x", "\\\tx", "12\\. x", "3\\) x", "12\\.", "1999年",
  ]);
  const nested = roundTrip([{ text: "- x", style: text(1) }, { text: "> y", style: text(0, "quote") }]);
  assert.equal(nested.source, head + "# 題\n- \\- x\n> \\> y\n");
});

test("depth, numbering, quotes, empty rows and skipped levels", () => {
  const rows: Row[] = [
    { text: "", style: text() },
    { text: "", style: text(0, "quote") },
    { text: "", style: text(1) },
    { text: "", style: text(1, "quote", 3) },
    { text: "深い", style: text(3, "text", 10) },
    { text: "地", style: text() },
  ];
  const { source, rows: parsed } = roundTrip(rows);
  assert.equal(source, head + "# 題\n\n>\n-\n3. >\n        10. 深い\n地\n");
  assert.deepEqual(parsed.map(row => row.style), rows.map(row => row.style));
});

test("code blocks group rows of one depth and pick a fence longer than any backtick run", () => {
  const { source, rows } = roundTrip([
    { text: "a ``` b", style: text(0, "code") },
    { text: "", style: text(0, "code") },
    { text: "  indented", style: text(0, "code") },
    { text: "x", style: text(2, "code") },
    { text: "*not* {parsed}", style: text(2, "code") },
  ]);
  assert.equal(source, head + "# 題\n````\na ``` b\n\n  indented\n````\n        ```\n        x\n        *not* {parsed}\n        ```\n");
  assert.deepEqual(rows.map(row => [row.text, row.style!.depth]), [["a ``` b", 0], ["", 0], ["  indented", 0], ["x", 2], ["*not* {parsed}", 2]]);
});

test("code blocks keep their language on the opening fence", () => {
  const { source, rows } = roundTrip([
    { text: "const x = 1", style: { kind: "code", depth: 0, lang: "javascript" } },
    { text: "return x", style: { kind: "code", depth: 0, lang: "javascript" } },
    { text: "print(1)", style: { kind: "code", depth: 1, lang: "c++" } },
  ]);
  assert.equal(source, head + "# 題\n```javascript\nconst x = 1\nreturn x\n```\n    ```c++\n    print(1)\n    ```\n");
  assert.deepEqual(rows.map(row => row.style!.lang), ["javascript", "javascript", "c++"]);
  assert.throws(() => serializeNote(doc("題", [{ text: "x", style: { kind: "code", depth: 0, lang: "a b" } }])));
});

test("headers keep unknown keys, CRLF files stay CRLF, and empty titles are written as #", () => {
  const source = "<!-- poem 1\r\nid: 0f\r\nmode: outline\r\nfuture-key: 値\r\nempty:\r\n-->\r\n#\r\n本文\r\n";
  const parsed = parseNote(source);
  assert.deepEqual(parsed.header, [["id", "0f"], ["mode", "outline"], ["future-key", "値"], ["empty", ""]]);
  assert.equal(parsed.eol, "\r\n");
  assert.equal(parsed.title, "");
  assert.equal(serializeNote(parsed, parsed.eol), source);
});

test("malformed files are rejected with a line and column", () => {
  const bad: [string, number, number][] = [
    ["# 題\n", 1, 1],
    ["<!-- poem 2\n-->\n# 題\n", 1, 1],
    ["<!-- poem 1\n-->\n# 題", 3, 4],
    ["<!-- poem 1\r\n-->\n# 題\r\n", 2, 4],
    ["<!-- poem 1\nKey: v\n-->\n# 題\n", 2, 1],
    ["<!-- poem 1\na: \n-->\n# 題\n", 2, 3],
    ["<!-- poem 1\na: 1\na: 2\n-->\n# 題\n", 3, 1],
    ["<!-- poem 1\n-->\n#題\n", 3, 1],
    [head + "# 題\n  - x\n", 5, 3],
    [head + "# 題\n    x\n", 5, 5],
    [head + "# 題\n-x\n    -x\n", 6, 6],
    [head + "# 題\n01. x\n", 5, 1],
    [head + "# 題\n>x\n", 5, 2],
    [head + "# 題\n**x\n", 5, 4],
    [head + "# 題\n****\n", 5, 3],
    [head + "# 題\n{x|}\n", 5, 4],
    [head + "# 題\n{|x}\n", 5, 2],
    [head + "# 題\n{x\n", 5, 1],
    [head + "# 題\n{a{b|c}|d}\n", 5, 3],
    [head + "# 題\n[a](ftp://x)\n", 5, 5],
    [head + "# 題\n[a] b\n", 5, 4],
    [head + "# 題\na\\b\n", 5, 2],
    [head + "# 題\na\\\n", 5, 2],
    [head + "# 題\n```\nx\n", 5, 1],
    [head + "# 題\n```\n```\n", 5, 1],
    [head + "# 題\n``` js\nx\n```\n", 5, 4],
    [head + "# 題\n```js\nx\n```js\n", 5, 1],
    [head + "# 題\n    ```\n  x\n    ```\n", 6, 1],
  ];
  for (const [source, line, column] of bad) {
    assert.throws(() => parseNote(source), (error: unknown) => {
      assert.ok(error instanceof NoteFormatError, source);
      assert.deepEqual([error.line, error.column], [line, column], source);
      return true;
    });
  }
});

test("adjacent links with the same address are merged when read", () => {
  const { rows } = parseNote(head + "# 題\n[a](https://e.com)[b](https://e.com)\n");
  assert.deepEqual(rows[0]!.spans, [{ mark: "link", from: 0, to: 2, value: "https://e.com/" }]);
});

test("the mode header is read, defaults to outline and rejects unknown values", () => {
  assert.equal(parseNote(head + "# 題\n").mode, "outline");
  assert.equal(parseNote("<!-- poem 1\nmode: outline\n-->\n# 題\n").mode, "outline");
  assert.equal(parseNote("<!-- poem 1\nmode: prose\n-->\n# 題\n").mode, "prose");
  for (const value of ["mode: Prose", "mode: novel", "mode:"]) {
    assert.throws(() => parseNote(`<!-- poem 1\n${value}\n-->\n# 題\n`), (error: unknown) =>
      error instanceof NoteFormatError && error.line === 2);
  }
  assert.throws(() => serializeNote({ header: [["mode", "novel"]], title: "", rows: [] }));
});

test("a file without mode is a legacy outline: its non-empty root text rows are read as level-1 headings", () => {
  const parsed = parseNote("<!-- poem 1\n-->\n# 題\nトピック\n- 項目\n\n> 引用\n## 見出し\n");
  assert.equal(parsed.mode, "outline");
  assert.deepEqual(parsed.rows.map(row => [row.text, row.style]), [
    ["トピック", { kind: "heading", depth: 0, level: 1 }],
    ["項目", text(1)],
    ["", text()],
    ["引用", text(0, "quote")],
    ["見出し", { kind: "heading", depth: 0, level: 1 }],
  ]);
  // mode のあるファイルの地の文は、そのまま段落として読む。
  assert.deepEqual(parseNote(head + "# 題\n段落\n").rows[0]!.style, text());
});

test("the header keeps unknown keys after mode and is written back canonically", () => {
  const source = "<!-- poem 1\nmode: prose\nfuture: 1\n-->\n# 題\n";
  const parsed = parseNote(source);
  assert.deepEqual(parsed.header, [["mode", "prose"], ["future", "1"]]);
  assert.equal(serializeNote(parsed), source);
});

test("headings round-trip as ## to #### and keep inline marks", () => {
  const { source, rows } = roundTrip([
    { text: "大見出し", style: { kind: "heading", depth: 0, level: 1 } },
    { text: "", style: { kind: "heading", depth: 0, level: 2 } },
    { text: "#小", style: { kind: "heading", depth: 0, level: 3 }, spans: [{ mark: "bold", from: 1, to: 2, value: true }] },
    { text: "## 地の文", style: text() },
  ]);
  assert.equal(source, head + "# 題\n## 大見出し\n###\n#### \\#**小**\n\\## 地の文\n");
  assert.deepEqual(rows.map(row => row.style), [
    { kind: "heading", depth: 0, level: 1 }, { kind: "heading", depth: 0, level: 2 }, { kind: "heading", depth: 0, level: 3 }, text(),
  ]);
});

test("lines starting with # that are not headings read as text, and a trailing space after the marker is an error", () => {
  const parsed = parseNote(head + "# 題\n#一つ\n##### 五つ\n##続き\n");
  assert.deepEqual(parsed.rows.map(row => [row.text, row.style?.kind]), [["#一つ", "text"], ["##### 五つ", "text"], ["##続き", "text"]]);
  assert.throws(() => parseNote(head + "# 題\n## \n"), (error: unknown) => error instanceof NoteFormatError && error.line === 5);
  assert.throws(() => serializeNote(doc("題", [{ text: "x", style: { kind: "heading", depth: 1, level: 1 } }])), /Invalid heading/);
  assert.throws(() => serializeNote(doc("題", [{ text: "x", style: { kind: "heading", depth: 0, level: 4 } }])), /Invalid heading/);
});

test("rows without marks are written the same as through the slow path", () => {
  const alphabet = [..."ab1.)-_#> \t\\*`{[<~+=!]|}あ漢😀 "];
  let seed = 7;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let n = 0; n < 5000; n++) {
    const text = Array.from({ length: Math.floor(random() * 8) }, () => alphabet[Math.floor(random() * alphabet.length)]).join("");
    // 値が偽の装飾は書き出されないが、遅い経路を通らせる。
    const slow = serializeInline({ text, spans: [{ mark: "bold", from: 0, to: 0, value: false }] });
    assert.equal(serializeInline({ text }), slow, JSON.stringify(text));
    assert.equal(serializeInline({ text, spans: [] }), slow, JSON.stringify(text));
  }
  for (const broken of ["a\nb", "a\rb", "\n", "\r", "a\r\nb"]) {
    assert.throws(() => serializeInline({ text: broken }), /line breaks/);
    assert.throws(() => serializeInline({ text: broken, spans: [] }), /line breaks/);
    assert.throws(() => serializeNote(doc("題", [{ text: broken }])), /line breaks/);
  }
});
