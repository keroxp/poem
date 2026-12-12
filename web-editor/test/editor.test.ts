import assert from "node:assert/strict";
import test from "node:test";
import { history, redo, undo } from "@codemirror/commands";
import { EditorSelection, EditorState } from "@codemirror/state";
import type { TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { insertRows, parseNotation, pasteRich, toHtml } from "../src/clipboard.ts";
import { automaticLinks, format, markActive, rubyContext, saveRuby, serializeRange, linkAddress, linkContext, saveLink } from "../src/inline.ts";
import type { Row, Span } from "../src/note.ts";
import { createNote, inlineAt, note, noteHistory, plain, readRow, styleAt } from "../src/note.ts";
import { wordAt } from "../src/words.ts";
import { activeBlock, arrange, toggleBlock, backspace, cycleKind, enter, indent, insertCode, insertLineBelow, selectAllMatches, stepLine, stepWord } from "../src/outline.ts";

const text = (text: string, depth = 0, spans?: Span[]): Row => ({ text, style: { ...plain, depth }, spans: spans as Span[] });

interface TestView {
  at(number: number, from: number, to?: number): void;
  type(value: string, userEvent?: string): void;
  row(number: number): Required<Row>;
}

function editor(rows: Row[]) {
  const { doc, extension } = createNote(rows);
  const view = {
    state: EditorState.create({
      doc,
      extensions: [extension, noteHistory, history(), EditorState.allowMultipleSelections.of(true)],
    }),
    dispatch(spec: TransactionSpec) { view.state = view.state.update(spec).state; },
    at(number: number, from: number, to = from) {
      const line = view.state.doc.line(number);
      view.dispatch({ selection: EditorSelection.range(line.from + from, line.from + to) });
    },
    type(value: string, userEvent = "input.type") {
      view.dispatch({ ...view.state.replaceSelection(value), userEvent });
    },
    row(number: number) { return readRow(view.state, number); },
  };
  return view as unknown as EditorView & TestView;
}

function rows(view: EditorView & TestView) {
  return Array.from({ length: view.state.doc.lines }, (_, i) => {
    const row = view.row(i + 1);
    return [row.text, row.style.depth, row.style.kind];
  });
}

test("Enter moves from title to body, splits root headings and exits empty list items", () => {
  const view = editor([text("Title")]);
  enter(view);
  view.type("HeadingChild");
  view.at(2, 7);
  enter(view);
  assert.deepEqual(rows(view), [
    ["Title", 0, "text"], ["Heading", 0, "text"], ["Child", 1, "text"],
  ]);
  view.at(3, 5);
  enter(view);
  assert.equal(view.row(4).style.depth, 1);
  enter(view);
  assert.deepEqual(rows(view).slice(3), [["", 0, "text"], ["", 0, "text"]]);
  assert.equal(view.state.selection.main.head, view.state.doc.length);
});

test("Command+Enter inserts a sibling after descendants without splitting the current line", () => {
  const view = editor([text("Title"), text("Heading"), text("Child", 1), text("Next")]);
  view.at(2, 3);
  insertLineBelow(view);
  assert.deepEqual(rows(view), [
    ["Title", 0, "text"], ["Heading", 0, "text"], ["Child", 1, "text"], ["", 0, "text"], ["Next", 0, "text"],
  ]);
  assert.equal(view.state.selection.main.head, view.state.doc.line(4).from);
  undo(view);
  assert.equal(view.state.doc.lines, 4);
});

test("Command+Enter exits code and quote blocks at their depth", () => {
  for (const kind of ["code", "quote"] as const) {
    const view = editor([text("Title"), text("Heading"),
      { text: "first", style: { kind, depth: 1 } }, { text: "second", style: { kind, depth: 1 } },
      text("Next", 1)]);
    view.at(3, 2);
    insertLineBelow(view);
    assert.deepEqual(rows(view).slice(2), [
      ["first", 1, kind], ["second", 1, kind], ["", 1, "text"], ["Next", 1, "text"],
    ]);
    assert.equal(view.state.selection.main.head, view.state.doc.line(5).from);
    view.at(3, 2);
    insertLineBelow(view);
    assert.equal(view.state.doc.lines, 6);
    assert.equal(view.state.selection.main.head, view.state.doc.line(5).from);
  }
});

test("outdenting to a parent level preserves siblings, and move/duplicate carry descendants and marks", () => {
  const bold: Span[] = [{ mark: "bold", from: 0, to: 1, value: true }];
  const view = editor([text("Title"), text("Heading"), text("A", 1), text("x", 2, bold),
    text("child", 3), text("y", 2), text("B", 1), text("Other")]);
  view.at(4, 1);
  indent(view, -1, true);
  assert.deepEqual(rows(view).map(([label, depth]) => [label, depth]), [
    ["Title", 0], ["Heading", 0], ["A", 1], ["y", 2], ["x", 1], ["child", 2], ["B", 1], ["Other", 0],
  ]);
  arrange(view, true);
  assert.equal(view.row(5).text, "B");
  assert.deepEqual(view.row(6).spans, bold);
  assert.equal(view.row(7).style.depth, 2);
  arrange(view, false, true);
  assert.deepEqual(view.row(6).spans, bold);
  assert.deepEqual(view.row(8).spans, bold);
  undo(view);
  assert.equal(view.state.doc.lines, 8);
  redo(view);
  assert.equal(view.state.doc.lines, 10);
});

test("code and quote kinds preserve depth and commands leave the complete block", () => {
  const view = editor([text("Title"), text("Heading"), text("Item", 1), text("Sibling", 1)]);
  view.at(3, 4);
  insertCode(view);
  view.type("first");
  enter(view);
  view.type("\tsecond");
  assert.deepEqual(rows(view).slice(3, 5), [["first", 1, "code"], ["\tsecond", 1, "code"]]);
  insertCode(view);
  view.type("after");
  assert.deepEqual(rows(view).slice(5), [["after", 1, "text"], ["Sibling", 1, "text"]]);
  cycleKind(view);
  assert.equal(view.row(6).style.kind, "quote");
  cycleKind(view);
  assert.equal(view.row(6).style.kind, "code");
  indent(view, -1, true);
  assert.equal(view.row(6).style.kind, "text");
  assert.equal(view.row(6).style.depth, 1);
});

test("joining a list item preserves inline spans and adjacent line metadata", () => {
  const view = editor([text("Title"), text("Header"), text("a", 1, [{ mark: "italic", from: 0, to: 1, value: true }]),
    text("b", 1), text("c", 2)]);
  view.at(3, 0);
  backspace(view);
  assert.equal(view.row(2).text, "Headera");
  assert.deepEqual(view.row(2).spans, [{ mark: "italic", from: 6, to: 7, value: true }]);
  assert.equal(view.row(3).style.depth, 1);
  assert.equal(view.row(4).style.depth, 2);
});

test("typing style can turn on and off at a run boundary and survives history", () => {
  const view = editor([text("Title"), text("Heading")]);
  view.at(2, 7);
  format(view, "bold");
  view.type("ab");
  format(view, "bold");
  view.type("cd");
  assert.deepEqual(view.row(2).spans, [{ mark: "bold", from: 7, to: 9, value: true }]);
  view.at(2, 8, 9);
  format(view, "bold");
  assert.deepEqual(view.row(2).spans, [{ mark: "bold", from: 7, to: 8, value: true }]);
  undo(view);
  assert.equal(view.row(2).spans[0].to, 9);
  redo(view);
  assert.equal(view.row(2).spans[0].to, 8);
});

test("plain multi-line paste follows the current list depth without stale markers", () => {
  const view = editor([text("Title"), text("List", 1), text("Nested", 2)]);
  view.at(2, 2);
  view.type("x\ny", "input.paste");
  assert.deepEqual(rows(view).slice(1), [["Lix", 1, "text"], ["yst", 1, "text"], ["Nested", 2, "text"]]);
  undo(view);
  assert.equal(styleAt(view.state, 3).depth, 2);
  view.dispatch({ selection: EditorSelection.range(0, view.state.doc.length) });
  view.type("Other title\nPlain body", "input.paste");
  assert.deepEqual(rows(view), [["Other title", 0, "text"], ["Plain body", 0, "text"]]);
});

test("automatic links trim punctuation, and removal disables detection until undone", () => {
  const view = editor([text("Title https://example.org"), text("See https://example.org/path。")]);
  const { state } = view;
  const links = Array.from(automaticLinks(state, state.doc.line(2)));
  assert.equal(links[0].value, "https://example.org/path");
  assert.equal(linkAddress("javascript:alert(1)"), null);
  assert.equal(linkAddress("poem://page?title=example")!.searchParams.get("title"), "example");
  assert.equal(linkAddress("poem://page"), null);
  assert.equal(linkAddress("narrative://page?title=example"), null);
  view.at(2, 8);
  const context = linkContext(view)!;
  saveLink(view, context, context.label, null);
  assert.equal(inlineAt(view.state.field(note).inline.link, links[0]!.from)!.value, false);
  assert.deepEqual(Array.from(automaticLinks(view.state, view.state.doc.line(2))), []);
  undo(view);
  assert.equal(Array.from(automaticLinks(view.state, view.state.doc.line(2))).length, 1);
});

test("all matches can be edited together", () => {
  const view = editor([text("Title"), text("cat cat"), text("cat")]);
  view.at(3, 2);
  selectAllMatches(view);
  assert.equal(view.state.selection.ranges.length, 3);
  view.type("dog");
  assert.equal(view.state.doc.toString(), "Title\ndog dog\ndog");
});

test("word segmentation follows Intl.Segmenter for Japanese text", () => {
  assert.deepEqual(wordAt("今日は晴れです", 1), { from: 0, to: 2 });
  assert.deepEqual(wordAt("foo_bar baz-qux", 9), { from: 8, to: 11 });
  assert.equal(wordAt("a, b", 2), undefined);
});

test("word stepping extends forward, shrinks back, and flips past the anchor", () => {
  const view = editor([text("Title"), text("one two three"), text("four")]);
  const selected = () => {
    const { anchor, head } = view.state.selection.main;
    return [view.state.sliceDoc(Math.min(anchor, head), Math.max(anchor, head)), head < anchor ? "back" : "fwd"];
  };
  view.at(2, 5);
  stepWord(view);
  assert.deepEqual(selected(), ["two", "fwd"]);
  stepWord(view);
  assert.deepEqual(selected(), ["two three", "fwd"]);
  stepWord(view);
  assert.deepEqual(selected(), ["two three\nfour", "fwd"]);
  stepWord(view, false);
  stepWord(view, false);
  stepWord(view, false);
  assert.deepEqual(selected(), ["", "fwd"]);
  stepWord(view, false);
  assert.deepEqual(selected(), ["one ", "back"]);
  stepWord(view);
  assert.deepEqual(selected(), ["", "fwd"]);
  view.at(2, 5);
  stepWord(view, false);
  assert.deepEqual(selected(), ["t", "back"]);
});

test("line stepping adds one line per repeat, shrinks, and flips past the anchor", () => {
  const view = editor([text("Title"), text("one"), text("two"), text("three")]);
  const selected = () => {
    const { anchor, head } = view.state.selection.main;
    return [view.state.sliceDoc(Math.min(anchor, head), Math.max(anchor, head)), head < anchor ? "back" : "fwd"];
  };
  view.at(3, 1);
  stepLine(view);
  assert.deepEqual(selected(), ["two\n", "fwd"]);
  stepLine(view);
  stepLine(view);
  stepLine(view);
  assert.deepEqual(selected(), ["two\nthree", "fwd"]);
  stepLine(view, false);
  stepLine(view, false);
  assert.deepEqual(selected(), ["", "fwd"]);
  stepLine(view, false);
  assert.deepEqual(selected(), ["one\n", "back"]);
  stepLine(view, false);
  assert.deepEqual(selected(), ["Title\none\n", "back"]);
  stepLine(view);
  assert.deepEqual(selected(), ["one\n", "back"]);
});

test("toolbar state follows the selection and formatting toggles off again", () => {
  const view = editor([text("Title"), text("plain bold")]);
  view.at(2, 6, 10);
  assert.equal(markActive(view.state, "bold"), false);
  format(view, "bold");
  assert.equal(markActive(view.state, "bold"), true);
  view.at(2, 0, 10);
  assert.equal(markActive(view.state, "bold"), false);
  view.at(2, 7);
  assert.equal(markActive(view.state, "bold"), true);
  view.at(2, 6, 10);
  format(view, "bold");
  assert.equal(markActive(view.state, "bold"), false);
  view.at(2, 3);
  format(view, "italic");
  assert.equal(markActive(view.state, "italic"), true);
});

test("block buttons toggle quote and code on the selected lines", () => {
  const view = editor([text("Title"), text("one"), text("two")]);
  view.dispatch({ selection: EditorSelection.range(view.state.doc.line(2).from, view.state.doc.length) });
  assert.equal(activeBlock(view.state), undefined);
  toggleBlock(view, "quote");
  assert.equal(activeBlock(view.state), "quote");
  assert.deepEqual([2, 3].map(n => styleAt(view.state, n).kind), ["quote", "quote"]);
  toggleBlock(view, "quote");
  assert.equal(activeBlock(view.state), undefined);
  toggleBlock(view, "code");
  assert.equal(activeBlock(view.state), "code");
  toggleBlock(view, "quote");
  assert.equal(activeBlock(view.state), "quote");
  toggleBlock(view, "code");
  assert.deepEqual([2, 3].map(n => styleAt(view.state, n).kind), ["code", "code"]);
  toggleBlock(view, "quote");
  assert.deepEqual([2, 3].map(n => styleAt(view.state, n).kind), ["quote", "quote"]);
  toggleBlock(view, "quote");
  assert.deepEqual([2, 3].map(n => styleAt(view.state, n).kind), ["text", "text"]);
});

test("underline toggles and ruby is written per range without spreading to typed text", () => {
  const view = editor([text("Title"), text("漢字を読む")]);
  view.at(2, 0, 2);
  format(view, "underline");
  assert.equal(markActive(view.state, "underline"), true);
  format(view, "underline");
  assert.equal(markActive(view.state, "underline"), false);

  const context = rubyContext(view)!;
  assert.deepEqual([context.from - view.state.doc.line(2).from, context.base, context.reading], [0, "漢字", ""]);
  saveRuby(view, context, "かんじ");
  assert.equal(markActive(view.state, "ruby"), true);
  view.at(2, 1);
  assert.equal(rubyContext(view)!.reading, "かんじ");
  view.at(2, 2);
  view.type("x");
  assert.deepEqual(view.row(2).spans, [{ mark: "ruby", from: 0, to: 2, value: "かんじ" }]);
  view.at(2, 1);
  saveRuby(view, rubyContext(view)!, "");
  view.at(2, 0, 2);
  assert.equal(markActive(view.state, "ruby"), false);
});

test("copying includes ruby and emphasis dots in 《》 notation", () => {
  const view = editor([text("Title"), text("漢字と強調とひらがな本文", 0, [
    { mark: "ruby", from: 0, to: 2, value: "かんじ" },
    { mark: "emphasis", from: 3, to: 5, value: true },
    { mark: "ruby", from: 6, to: 10, value: "ほんぶん" },
  ]), text("次の行")]);
  const all = () => serializeRange(view.state, 0, view.state.doc.length);
  assert.equal(all(), "Title\n漢字《かんじ》と《《強調》》と｜ひらがな《ほんぶん》本文\n次の行");
  const line = view.state.doc.line(2);
  assert.equal(serializeRange(view.state, line.from + 1, line.from + 5), "｜字《かんじ》と《《強調》》");
  assert.equal(serializeRange(view.state, line.from + 3, line.from + 4), "《《強》》");
});

test("a caret inside a word toggles the whole word, a caret at its edge toggles typing", () => {
  const view = editor([text("Title"), text("hello world")]);
  view.at(2, 2);
  assert.equal(markActive(view.state, "bold"), false);
  format(view, "bold");
  assert.deepEqual(view.row(2).spans, [{ mark: "bold", from: 0, to: 5, value: true }]);
  assert.equal(markActive(view.state, "bold"), true);
  view.at(2, 3);
  format(view, "bold");
  assert.deepEqual(view.row(2).spans, []);
  assert.equal(markActive(view.state, "bold"), false);

  const edge = editor([text("Title"), text("hello world")]);
  edge.at(2, 5);
  format(edge, "bold");
  assert.deepEqual(edge.row(2).spans, []);
  assert.equal(markActive(edge.state, "bold"), true);
  edge.type("!");
  assert.deepEqual(edge.row(2).spans, [{ mark: "bold", from: 5, to: 6, value: true }]);
});

test("a caret inside a formatted run removes the whole run, not just one word", () => {
  const view = editor([text("Title"), text("one two three four", 0, [{ mark: "bold", from: 4, to: 13, value: true }])]);
  view.at(2, 6);
  assert.equal(markActive(view.state, "bold"), true);
  format(view, "bold");
  assert.deepEqual(view.row(2).spans, []);
  assert.equal(markActive(view.state, "bold"), false);

  view.dispatch({ selection: EditorSelection.cursor(view.state.doc.line(2).from + 4) });
  format(view, "italic");
  assert.deepEqual(view.row(2).spans, []);
});

test("re-applying right after a caret-only removal restores the removed range until the buffer changes", () => {
  const view = editor([text("Title"), text("one two three four", 0, [{ mark: "bold", from: 4, to: 13, value: true }])]);
  view.at(2, 6);
  format(view, "bold");
  assert.deepEqual(view.row(2).spans, []);
  format(view, "bold");
  assert.deepEqual(view.row(2).spans, [{ mark: "bold", from: 4, to: 13, value: true }]);

  // 解除したあとで文字を入力した場合は、通常の動作(単語だけに付く)。
  format(view, "bold");
  assert.deepEqual(view.row(2).spans, []);
  view.at(2, 6);
  view.type("x");
  view.at(2, 6);
  format(view, "bold");
  assert.deepEqual(view.row(2).spans, [{ mark: "bold", from: 4, to: 8, value: true }]);
});

test("rich paste keeps formatting, kinds and relative depth", () => {
  const view = editor([text("Title"), text("plain", 0, [{ mark: "bold", from: 0, to: 5, value: true }]),
    text("child", 1), text("quote", 0), text("target")]);
  const rows: Row[] = [
    { text: "ain", style: { kind: "text", depth: 0 }, spans: [{ mark: "bold", from: 0, to: 3, value: true }] },
    { text: "chil", style: { kind: "text", depth: 1 }, spans: [] },
    { text: "q", style: { kind: "quote", depth: 1 }, spans: [{ mark: "ruby", from: 0, to: 1, value: "き" }] },
  ];
  view.at(5, 3);
  insertRows(view, rows);
  assert.equal(view.state.sliceDoc(view.state.doc.line(5).from), "tarain\nchil\nqget");
  assert.deepEqual(view.row(5).spans, [{ mark: "bold", from: 3, to: 6, value: true }]);
  assert.deepEqual([6, 7].map(n => view.row(n).style), [{ kind: "text", depth: 1 }, { kind: "quote", depth: 1 }]);
  assert.deepEqual(view.row(7).spans, [{ mark: "ruby", from: 0, to: 1, value: "き" }]);
  assert.equal(view.state.selection.main.head, view.state.doc.line(7).from + 1);
});

test("pasting 《》 notation restores ruby and emphasis dots", () => {
  assert.deepEqual(parseNotation("漢字《かんじ》と｜ひらがな《ほんぶん》と《《強調》》").map(row => [row.text, row.spans]), [[
    "漢字とひらがなと強調", [
      { mark: "ruby", from: 0, to: 2, value: "かんじ" },
      { mark: "ruby", from: 3, to: 7, value: "ほんぶん" },
      { mark: "emphasis", from: 8, to: 10, value: true },
    ]]]);
  const view = editor([text("Title"), text("ab")]);
  view.at(2, 1);
  const event = { clipboardData: { getData: () => "漢字《かんじ》\n次《つぎ》" }, preventDefault() {} } as unknown as ClipboardEvent;
  assert.equal(pasteRich(event, view), true);
  assert.equal(view.state.doc.toString(), "Title\na漢字\n次b");
  assert.deepEqual(view.row(2).spans, [{ mark: "ruby", from: 1, to: 3, value: "かんじ" }]);
  assert.deepEqual(view.row(3).spans, [{ mark: "ruby", from: 0, to: 1, value: "つぎ" }]);
});

test("toHtml keeps the title, decorations, nested lists, quotes and code", () => {
  const rows = [
    { text: "題", style: { kind: "text", depth: 0 } },
    { text: "a<b", style: { kind: "text", depth: 0 }, spans: [{ mark: "bold" as const, from: 0, to: 1, value: true }, { mark: "link" as const, from: 2, to: 3, value: "https://x.test" }] },
    { text: "漢字", style: { kind: "text", depth: 1 }, spans: [{ mark: "ruby" as const, from: 0, to: 2, value: "かんじ" }] },
    { text: "子", style: { kind: "text", depth: 2 } },
    { text: "番号", style: { kind: "text", depth: 1, number: 3 } },
    { text: "引用", style: { kind: "quote", depth: 1 } },
    { text: "x = 1", style: { kind: "code", depth: 0 } },
    { text: "y = 2", style: { kind: "code", depth: 0 } },
    { text: "項目", style: { kind: "text", depth: 1 } },
    { text: "z", style: { kind: "code", depth: 1 } },
  ];
  assert.equal(toHtml(rows, true), [
    "<h1>題</h1>",
    '<p><b>a</b>&lt;<a href="https://x.test">b</a></p>',
    "<ul><li><ruby>漢字<rt>かんじ</rt></ruby><ul><li>子</li></ul></li>",
    '</ul><ol start="3"><li>番号</li></ol><ul><li><blockquote>引用</blockquote></li></ul>',
    "<pre><code>x = 1\ny = 2</code></pre>",
    "<ul><li>項目<pre><code>z</code></pre></li></ul>",
  ].join(""));
});

test("undo and redo restore the formatting of an entire typing group", () => {
  const view = editor([text("Title"), text("Heading")]);
  view.at(2, 7);
  format(view, "bold");
  view.type("a");
  view.type("b");
  undo(view);
  assert.equal(view.row(2).text, "Heading");
  assert.deepEqual(view.row(2).spans, []);
  redo(view);
  assert.equal(view.row(2).text, "Headingab");
  assert.deepEqual(view.row(2).spans, [{ mark: "bold", from: 7, to: 9, value: true }]);
});

test("code lines carry no inline decoration", () => {
  const code = { ...plain, kind: "code" as const };
  const view = editor([text("Title"), { text: "const x", style: code, spans: [] }, text("plain bold")]);
  view.at(2, 0, 5);
  format(view, "bold");
  assert.deepEqual(view.row(2).spans, []);
  assert.equal(markActive(view.state, "bold"), false);
  assert.equal(rubyContext(view), null);
  view.at(2, 3);
  format(view, "bold");
  view.type("y");
  assert.deepEqual(view.row(2).spans, []);

  const bold: Span[] = [{ mark: "bold", from: 6, to: 10, value: true }, { mark: "ruby", from: 0, to: 5, value: "よみ" }];
  const mixed = editor([text("Title"), text("plain bold", 0, bold)]);
  mixed.at(2, 0);
  toggleBlock(mixed, "code");
  assert.equal(styleAt(mixed.state, 2).kind, "code");
  assert.deepEqual(mixed.row(2).spans, []);
  undo(mixed);
  assert.equal(styleAt(mixed.state, 2).kind, "text");
  assert.deepEqual(mixed.row(2).spans, bold);

  const quoted = editor([text("Title"), text("plain bold", 0, bold)]);
  quoted.at(2, 0);
  toggleBlock(quoted, "quote");
  assert.deepEqual(quoted.row(2).spans, bold);
});

test("formatting again at the end of a run leaves it, even if the same caret is reported again", () => {
  const view = editor([text("Title"), text("run code", 0, [{ mark: "code", from: 4, to: 8, value: true }])]);
  view.at(2, 8);
  assert.equal(markActive(view.state, "code"), true);
  format(view, "code");
  assert.equal(markActive(view.state, "code"), false);
  view.at(2, 8);
  assert.equal(markActive(view.state, "code"), false);
  view.type("!");
  assert.deepEqual(view.row(2).spans, [{ mark: "code", from: 4, to: 8, value: true }]);
});

test("moving the caret forgets the formatting chosen for the next character", () => {
  const view = editor([text("Title"), text("run code", 0, [{ mark: "code", from: 4, to: 8, value: true }])]);
  view.at(2, 8);
  format(view, "code");
  view.at(2, 7);
  view.at(2, 8);
  assert.equal(markActive(view.state, "code"), true);
});
