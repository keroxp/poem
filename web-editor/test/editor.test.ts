import assert from "node:assert/strict";
import test from "node:test";
import { history, redo, undo } from "@codemirror/commands";
import { EditorSelection, EditorState } from "@codemirror/state";
import type { TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { forgetCopy, insertRows, parseNotation, pasteRich, rememberCopy, rowsPayload, rowsType, toHtml } from "../src/clipboard.ts";
import { automaticLinks, format, markActive, rubyContext, saveRuby, serializeRange, linkAddress, linkContext, saveLink } from "../src/inline.ts";
import type { NoteMode, Row, Span } from "../src/note.ts";
import { createNote, inlineAt, note, noteHistory, noteMode, plain, readRow, styleAt } from "../src/note.ts";
import { wordAt } from "../src/words.ts";
import { parseMarkdownToNote, serializeStateToMarkdown } from "../src/markdown-codec.ts";
import { toMarkdown } from "../src/export-text.ts";
import { collectHeadings } from "../src/outline-view.ts";
import { moveSection, moveSections, activeBlock, activeHeading, activeList, arrange, setCodeLanguage, toggleBlock, backspace, cycleKind, enter, indent, insertCode, insertLineBelow, selectAllMatches, setHeading, stepLine, stepWord, toggleHeading, toggleList } from "../src/outline.ts";

const text = (text: string, depth = 0, spans?: Span[]): Row => ({ text, style: { ...plain, depth }, spans: spans as Span[] });
const topic = (text: string): Row => ({ text, style: { kind: "heading", depth: 0, level: 1 } });

interface TestView {
  at(number: number, from: number, to?: number): void;
  type(value: string, userEvent?: string): void;
  row(number: number): Required<Row>;
}

function editor(rows: Row[], mode: NoteMode = "outline") {
  const { doc, extension } = createNote(rows);
  const view = {
    state: EditorState.create({
      doc,
      extensions: [extension, noteMode.init(() => mode), noteHistory, history(), EditorState.allowMultipleSelections.of(true)],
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

test("Enter moves from title to a new topic, splits topics into items and exits empty list items into a new topic", () => {
  const view = editor([text("Title")]);
  enter(view);
  assert.deepEqual(view.row(2).style, { kind: "heading", depth: 0, level: 1 }, "本文の最初の行はトピック(見出し1)");
  view.type("HeadingChild");
  view.at(2, 7);
  enter(view);
  assert.deepEqual(rows(view), [
    ["Title", 0, "text"], ["Heading", 0, "heading"], ["Child", 1, "text"],
  ]);
  view.at(3, 5);
  enter(view);
  assert.equal(view.row(4).style.depth, 1);
  enter(view);
  assert.deepEqual(rows(view).slice(3), [["", 0, "text"], ["", 0, "heading"]]);
  assert.deepEqual(view.row(5).style, { kind: "heading", depth: 0, level: 1 });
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

test("outline topics: Command+Enter adds a topic after its items, Backspace at its start joins the line above, root paragraphs split into paragraphs", () => {
  const view = editor([text("Title"), topic("節"), text("項目", 1), topic("次")]);
  view.at(2, 1);
  insertLineBelow(view);
  assert.deepEqual(rows(view).slice(1), [["節", 0, "heading"], ["項目", 1, "text"], ["", 0, "heading"], ["次", 0, "heading"]]);
  assert.equal(view.state.selection.main.head, view.state.doc.line(4).from);
  // ⌘[ でも、階層1の項目はトピック(見出し1)になる。
  const lifted = editor([text("Title"), topic("節"), text("項目", 1), text("孫", 2)]);
  lifted.at(3, 0);
  indent(lifted, -1);
  assert.deepEqual(rows(lifted).slice(1), [["節", 0, "heading"], ["項目", 0, "heading"], ["孫", 1, "text"]]);
  const joined = editor([text("Title"), text("項目", 1), topic("節")]);
  joined.at(3, 0);
  assert.equal(backspace(joined), false, "トピックの行頭は前の行につなげる(既定の動作)");
  const paragraph = editor([text("Title"), text("一段落目")]);
  paragraph.at(2, 3);
  enter(paragraph);
  assert.deepEqual(rows(paragraph).slice(1), [["一段落", 0, "text"], ["目", 0, "text"]]);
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

test("outdenting keeps the row order and adopts following siblings, and move/duplicate carry descendants and marks", () => {
  const bold: Span[] = [{ mark: "bold", from: 0, to: 1, value: true }];
  const view = editor([text("Title"), text("Heading"), text("A", 1), text("x", 2, bold),
    text("child", 3), text("y", 2), text("B", 1), text("Other")]);
  view.at(4, 1);
  indent(view, -1, true);
  assert.deepEqual(rows(view).map(([label, depth]) => [label, depth]), [
    ["Title", 0], ["Heading", 0], ["A", 1], ["x", 1], ["child", 2], ["y", 2], ["B", 1], ["Other", 0],
  ]);
  arrange(view, true);
  assert.equal(view.row(4).text, "B");
  assert.equal(view.row(5).text, "x");
  assert.deepEqual(view.row(5).spans, bold);
  assert.equal(view.row(7).style.depth, 2);
  arrange(view, false, true);
  assert.deepEqual(view.row(5).spans, bold);
  assert.deepEqual(view.row(8).spans, bold);
  undo(view);
  assert.equal(view.state.doc.lines, 8);
  redo(view);
  assert.equal(view.state.doc.lines, 11);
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
  assert.equal(linkAddress("poem://page?title=example"), null);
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

test("toolbar state over several lines skips code rows and needs every line decorated", () => {
  const code = (text: string): Row => ({ text, style: { kind: "code", depth: 0 } });
  const view = editor([text("Title"), text("aa", 0, [{ mark: "bold", from: 0, to: 2, value: true }]), code("cc"), text("bb", 0, [{ mark: "bold", from: 0, to: 2, value: true }]), text("plain")]);
  const end = view.state.doc.line(4).to;
  view.dispatch({ selection: EditorSelection.single(view.state.doc.line(2).from, end) });
  assert.equal(markActive(view.state, "bold"), true);
  view.dispatch({ selection: EditorSelection.single(view.state.doc.line(2).from, view.state.doc.line(5).to) });
  assert.equal(markActive(view.state, "bold"), false);
  view.dispatch({ selection: EditorSelection.single(view.state.doc.line(3).from + 1, view.state.doc.line(3).to) });
  assert.equal(markActive(view.state, "bold"), false);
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

test("pasting headings into a list item turns the indented ones into items, so the note can still be saved", () => {
  const view = editor([text("Title"), topic("節"), text("項目", 1)]);
  view.at(3, 2);
  insertRows(view, [
    { text: "x", style: { kind: "text", depth: 0 }, spans: [] },
    { text: "H", style: { kind: "heading", depth: 0, level: 2 }, spans: [] },
  ]);
  assert.deepEqual(rows(view).slice(2), [["項目x", 1, "text"], ["H", 1, "text"]]);
  // 字下げされない見出しは見出しのまま。
  const root = editor([text("Title"), text("段落")]);
  root.at(2, 2);
  insertRows(root, [{ text: "", style: { kind: "text", depth: 0 }, spans: [] }, { text: "H", style: { kind: "heading", depth: 0, level: 2 }, spans: [] }]);
  assert.deepEqual(root.row(3).style, { kind: "heading", depth: 0, level: 2 });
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

test("prose mode: Enter on a root row starts a new paragraph instead of a child", () => {
  const view = editor([text("Title"), text("一段落目の文章")], "prose");
  view.at(2, 3);
  enter(view);
  assert.deepEqual(rows(view), [["Title", 0, "text"], ["一段落", 0, "text"], ["目の文章", 0, "text"]]);
  assert.equal(view.state.selection.main.head, view.state.doc.line(3).from);
  // アウトラインのトピックで同じ操作をすると子項目になる。
  const outline = editor([text("Title"), topic("一段落目の文章")]);
  outline.at(2, 3);
  enter(outline);
  assert.equal(outline.row(3).style.depth, 1);
});

test("prose mode: lists and quotes keep their Enter behaviour, and leaving an empty item adds no extra row", () => {
  const view = editor([text("Title"), text("項目", 1)], "prose");
  view.at(2, 2);
  enter(view);
  assert.deepEqual(rows(view), [["Title", 0, "text"], ["項目", 1, "text"], ["", 1, "text"]]);
  enter(view);
  assert.deepEqual(rows(view), [["Title", 0, "text"], ["項目", 1, "text"], ["", 0, "text"]]);
  assert.equal(view.state.selection.main.head, view.state.doc.length);
  const only = editor([text("Title"), text("", 1)], "prose");
  only.at(2, 0);
  enter(only);
  assert.deepEqual(rows(only), [["Title", 0, "text"], ["", 0, "text"]]);
  const outline = editor([text("Title"), text("", 1)]);
  outline.at(2, 0);
  enter(outline);
  assert.equal(outline.state.doc.lines, 3);
  const quote = editor([text("Title"), { text: "引用", style: { kind: "quote", depth: 0 } }], "prose");
  quote.at(2, 1);
  enter(quote);
  assert.deepEqual(rows(quote).slice(1), [["引", 0, "quote"], ["用", 0, "quote"]]);
});

test("prose mode: Tab turns paragraphs and headings into bullet items, Shift-Tab turns them back", () => {
  const view = editor([text("Title"), text("段落"), { text: "見出し", style: { kind: "heading", depth: 0, level: 1 } }, text("次の段落")], "prose");
  view.dispatch({ selection: EditorSelection.range(view.state.doc.line(2).from + 1, view.state.doc.line(3).to) });
  assert.equal(indent(view, 1, true), true);
  assert.deepEqual(rows(view).slice(1), [["段落", 1, "text"], ["見出し", 1, "text"], ["次の段落", 0, "text"]]);
  assert.equal(view.row(2).style.number, undefined);
  assert.equal(view.state.selection.main.from, view.state.doc.line(2).from + 1, "選択は同じ文字に残る");
  // 項目をさらに Tab で字下げし、⇧Tab で段落まで戻す。
  view.at(3, 0);
  indent(view, 1, true);
  assert.equal(view.row(3).style.depth, 2);
  indent(view, -1, true);
  indent(view, -1, true);
  assert.deepEqual(rows(view)[2], ["見出し", 0, "text"]);
  // 段落の ⇧Tab と、⌘] でも同じに動く。
  view.at(4, 0);
  assert.equal(indent(view, -1, true), true);
  assert.equal(view.row(4).style.depth, 0);
  indent(view, 1);
  assert.equal(view.row(4).style.depth, 1);
  // アウトラインの Tab は、トピックを前の行の下の項目にする。⇧Tab で階層1の項目はトピック(見出し1)に戻る。
  const outline = editor([text("Title"), topic("節"), topic("次の節"), text("項目", 1)]);
  outline.at(3, 1);
  indent(outline, 1, true);
  assert.deepEqual(rows(outline).slice(1), [["節", 0, "heading"], ["次の節", 1, "text"], ["項目", 2, "text"]]);
  indent(outline, -1, true);
  assert.deepEqual(rows(outline).slice(1), [["節", 0, "heading"], ["次の節", 0, "heading"], ["項目", 1, "text"]]);
  assert.equal(outline.row(3).style.level, 1);
});

test("prose mode: Backspace on an empty root row only removes that row", () => {
  const source = () => [text("Title"), text("見出し"), text("子", 1), text(""), text("子2", 1), text("後ろ")];
  const prose = editor(source(), "prose");
  prose.at(4, 0);
  backspace(prose);
  assert.deepEqual(rows(prose), [["Title", 0, "text"], ["見出し", 0, "text"], ["子", 1, "text"], ["子2", 1, "text"], ["後ろ", 0, "text"]]);
  assert.equal(prose.state.selection.main.head, prose.state.doc.line(3).to);
  const outline = editor(source());
  outline.at(4, 0);
  backspace(outline);
  assert.deepEqual(rows(outline).slice(2), [["子", 1, "text"], ["子2", 1, "text"], ["後ろ", 0, "text"]]);
  // 末尾の空行も、その行だけを消す。
  const last = editor([text("Title"), text("本文"), text("")], "prose");
  last.at(3, 0);
  backspace(last);
  assert.deepEqual(rows(last), [["Title", 0, "text"], ["本文", 0, "text"]]);
  assert.equal(last.state.selection.main.head, last.state.doc.length);
});

const heading = (text: string, level: number): Row => ({ text, style: { kind: "heading", depth: 0, level } });
const styles = (view: EditorView & TestView) =>
  Array.from({ length: view.state.doc.lines }, (_, i) => {
    const { text, style } = view.row(i + 1);
    return [text, style.kind, style.depth, style.level ?? style.number ?? null];
  });

test("headings: set, toggle back to a paragraph and report the active level", () => {
  const view = editor([text("Title"), text("節"), text("本文")], "prose");
  view.at(2, 1);
  assert.equal(activeHeading(view.state), 0);
  setHeading(view, 2);
  assert.deepEqual(styles(view)[1], ["節", "heading", 0, 2]);
  assert.equal(activeHeading(view.state), 2);
  assert.equal(view.state.selection.main.head, view.state.doc.line(2).from + 1, "カーソルは同じ文字の位置に残る");
  toggleHeading(view, 2);
  assert.deepEqual(styles(view)[1], ["節", "text", 0, null]);
  // 段階の違う見出しを含む選択は混在。
  const mixed = editor([text("Title"), heading("一", 1), heading("二", 2)], "prose");
  mixed.at(2, 0);
  mixed.dispatch({ selection: EditorSelection.range(mixed.state.doc.line(2).from, mixed.state.doc.line(3).to) });
  assert.equal(activeHeading(mixed.state), undefined);
});

test("headings: Enter continues with a paragraph, Backspace at the start drops the heading", () => {
  const view = editor([text("Title"), heading("見出し", 1)], "prose");
  view.at(2, 3);
  enter(view);
  assert.deepEqual(styles(view).slice(1), [["見出し", "heading", 0, 1], ["", "text", 0, null]]);
  // 行頭の Enter は、見出しを残して前に空の段落を入れる。
  view.at(2, 0);
  enter(view);
  assert.deepEqual(styles(view).slice(1, 3), [["", "text", 0, null], ["見出し", "heading", 0, 1]]);
  view.at(3, 0);
  backspace(view);
  assert.deepEqual(styles(view)[2], ["見出し", "text", 0, null]);
  // 空の見出しで Enter を押すと、通常の段落になる。
  const empty = editor([text("Title"), heading("", 2)], "prose");
  empty.at(2, 0);
  enter(empty);
  assert.deepEqual(styles(empty), [["Title", "text", 0, null], ["", "text", 0, null]]);
});

test("lists: bullet and numbered toggles convert paragraphs and headings and turn back", () => {
  const view = editor([text("Title"), text("一"), heading("二", 1), text("三")], "prose");
  view.dispatch({ selection: EditorSelection.range(view.state.doc.line(2).from, view.state.doc.line(4).to) });
  toggleList(view, false);
  assert.deepEqual(styles(view).slice(1), [["一", "text", 1, null], ["二", "text", 1, null], ["三", "text", 1, null]]);
  assert.equal(activeList(view.state), "bullet");
  toggleList(view, true);
  assert.deepEqual(styles(view).slice(1), [["一", "text", 1, 1], ["二", "text", 1, 2], ["三", "text", 1, 3]]);
  assert.equal(activeList(view.state), "numbered");
  toggleList(view, true);
  assert.deepEqual(styles(view).slice(1), [["一", "text", 0, null], ["二", "text", 0, null], ["三", "text", 0, null]]);
  assert.equal(activeList(view.state), undefined);
});

test("lists: numbering continues from the previous numbered item and quotes stay as they are", () => {
  const view = editor([text("Title"), { text: "前", style: { kind: "text", depth: 1, number: 4 } }, text("次"),
    { text: "引用", style: { kind: "quote", depth: 0 } }], "prose");
  view.dispatch({ selection: EditorSelection.range(view.state.doc.line(3).from, view.state.doc.line(4).to) });
  toggleList(view, true);
  assert.deepEqual(styles(view).slice(2), [["次", "text", 1, 5], ["引用", "quote", 0, null]]);
});

test("pasting several lines into a heading continues with paragraphs", () => {
  const view = editor([text("Title"), heading("見出し", 1)], "prose");
  view.at(2, 3);
  view.type("\n続き", "input.paste");
  assert.deepEqual(styles(view).slice(1), [["見出し", "heading", 0, 1], ["続き", "text", 0, null]]);
});

test("prose mode: Command+Enter on a heading adds a paragraph right below it, and un-listing keeps root code rows", () => {
  const h = (level: number): Row => ({ text: level === 1 ? "A" : "B", style: { kind: "heading", depth: 0, level } });
  const view = editor([text("Title"), h(1), h(2), text("p")], "prose");
  view.at(2, 1);
  insertLineBelow(view);
  assert.deepEqual(rows(view).slice(1), [["A", 0, "heading"], ["", 0, "text"], ["B", 0, "heading"], ["p", 0, "text"]]);
  const list = editor([text("Title"), text("i", 1), { text: "code", style: { kind: "code", depth: 0 } }], "prose");
  list.dispatch({ selection: EditorSelection.range(list.state.doc.line(2).from, list.state.doc.line(3).to) });
  toggleList(list, false);
  assert.deepEqual(rows(list).slice(1), [["i", 0, "text"], ["code", 0, "code"]]);
});

const code = (text: string, lang?: string, depth = 0): Row => ({ text, style: lang ? { kind: "code", depth, lang } : { kind: "code", depth } });
const langs = (view: EditorView, from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => { const style = styleAt(view.state, from + i); return style.kind === "code" ? style.lang ?? "" : style.kind; });

test("setCodeLanguage changes every row of the block without touching the text, and undo restores it", () => {
  const view = editor([text("題"), code("a", "python"), code("b", "python"), text("後"), code("c", "python")]);
  const before = view.state.doc.toString();
  view.at(3, 0);
  setCodeLanguage(view, 3, "javascript");
  assert.equal(view.state.doc.toString(), before);
  assert.deepEqual(langs(view, 2, 5), ["javascript", "javascript", "text", "python"]);
  setCodeLanguage(view, 2, "");
  assert.deepEqual(langs(view, 2, 3), ["", ""]);
  undo(view);
  assert.deepEqual(langs(view, 2, 3), ["javascript", "javascript"]);
  undo(view);
  assert.deepEqual(langs(view, 2, 3), ["python", "python"]);
  redo(view);
  assert.deepEqual(langs(view, 2, 3), ["javascript", "javascript"]);
});

test("code rows keep the block language through paste, enter and kind changes", () => {
  const view = editor([text("題"), code("a", "javascript"), text("b"), text("c")]);
  view.at(2, 1);
  view.type("\nx\ny", "input.paste");
  assert.deepEqual(langs(view, 2, 4), ["javascript", "javascript", "javascript"]);
  view.at(4, 1);
  enter(view);
  assert.equal(styleAt(view.state, 5).lang, "javascript");
  // 直下の地の文をコードにすると、上のブロックの続きになり、その言語にそろう。
  view.at(6, 0);
  toggleBlock(view, "code");
  assert.deepEqual(langs(view, 6, 6), ["javascript"]);
  // コード以外にすると言語は消える。
  view.at(6, 0);
  toggleBlock(view, "quote");
  assert.equal(styleAt(view.state, 6).kind, "quote");
  assert.equal(styleAt(view.state, 6).lang, undefined);
});

test("rows pasted into a code block take that block's language", () => {
  const view = editor([text("題"), code("one", "javascript"), code("two", "javascript")]);
  view.at(2, 3);
  insertRows(view, [code("p1", "python"), code("p2", "python")]);
  assert.deepEqual(langs(view, 2, view.state.doc.lines), Array(view.state.doc.lines - 1).fill("javascript"));
});

test("toHtml marks the code language on the code element", () => {
  assert.equal(toHtml([text("題"), code("x", "python"), code("y", "python")], false), '<p>題</p><pre><code class="language-python">x\ny</code></pre>');
});

test("a code row added right above a block with a language takes that language", () => {
  const view = editor([text("題"), text("x"), code("a", "javascript"), code("b", "javascript")]);
  view.at(2, 0);
  toggleBlock(view, "code");
  assert.deepEqual(langs(view, 2, 4), ["javascript", "javascript", "javascript"]);
  // 上にも言語のあるブロックがあれば、そちらが先頭なので上の言語にそろう。
  const joined = editor([text("題"), code("p", "python"), text("x"), code("a", "javascript")]);
  joined.at(3, 0);
  toggleBlock(joined, "code");
  assert.deepEqual(langs(joined, 2, 3), ["python", "python"]);
});

test("Markdown 一時編集の Enter は1回につき1改行で、コピー時の段落整形とは独立する", () => {
  for (const ending of ["", "\n"]) {
    const { rows, meta } = parseMarkdownToNote("# 題\n甲乙\n\n\n丙" + ending);
    const view = editor(rows, "prose");
    assert.equal(view.state.doc.toString(), "題\n甲乙\n\n\n丙");
    view.at(2, 1);
    for (let count = 1; count <= 3; count++) {
      enter(view);
      assert.equal(serializeStateToMarkdown(view.state, meta), "# 題\n甲" + "\n".repeat(count) + "乙\n\n\n丙" + ending);
    }
    assert.equal(toMarkdown(rows), "# 題\n\n甲乙\n\n丙\n");
  }
});

test("相対リンクは Markdown 間の貼り付けで保持し、Poem への貼り付けでは文字と装飾を残す", () => {
  const source = editor(parseMarkdownToNote("[**案内**](../guide.md)").rows, "prose");
  const line = source.state.doc.line(2);
  rememberCopy(source.state, line.from, line.to, line.text);
  const event = { clipboardData: { getData: () => line.text }, preventDefault() {} } as unknown as ClipboardEvent;
  try {
    for (const markdown of [false, true]) {
      const target = editor([text("題"), text("")]);
      target.at(2, 0);
      assert.ok(pasteRich(event, target, markdown));
      assert.equal(target.row(2).text, "案内");
      assert.equal(linkContext(target)?.address, markdown ? "../guide.md" : "");
      assert.ok(target.row(2).spans.some(span => span.mark === "bold"));
    }
  } finally { forgetCopy(); }
});

test("別のウィンドウでコピーした装飾付きの行も、クリップボードの内容から貼り付けられる", () => {
  const source = editor([text("題"), { text: "太字", style: { kind: "text", depth: 0 }, spans: [{ mark: "bold", from: 0, to: 2, value: true }] }]);
  const line = source.state.doc.line(2);
  const payload = rowsPayload(source.state, line.from, line.to, line.text);
  forgetCopy();
  const event = { clipboardData: { getData: (type: string) => type === rowsType ? payload : line.text }, preventDefault() {} } as unknown as ClipboardEvent;
  const target = editor([text("題"), text("")]);
  target.at(2, 0);
  assert.ok(pasteRich(event, target));
  assert.ok(target.row(2).spans.some(span => span.mark === "bold"));
});

test("タイトルへ貼り付けると、タイトルは文字だけで、続く行は装飾を保つ", () => {
  const bold = [{ mark: "bold" as const, from: 0, to: 1, value: true }];
  const target = editor([text("題"), text("")]);
  target.at(1, 1);
  assert.ok(insertRows(target, [
    { text: "甲", style: { kind: "text", depth: 0 }, spans: bold },
    { text: "乙", style: { kind: "text", depth: 0 }, spans: bold },
  ]));
  assert.equal(target.state.doc.toString(), "題甲\n乙\n");
  assert.deepEqual(target.row(1).spans, []);
  assert.ok(target.row(2).spans.some(span => span.mark === "bold"));
});

test("タイトルへの貼り付けは装飾を持ち込まず、ルビは記法の文字で残る", () => {
  const target = editor([text("題名"), text("本文"), { text: "太字あ", style: { kind: "text", depth: 0 }, spans: [{ mark: "bold", from: 0, to: 2, value: true }] }]);
  target.dispatch({ selection: EditorSelection.range(1, target.state.doc.line(3).from) });
  assert.ok(insertRows(target, [{ text: "X", style: { kind: "text", depth: 0 }, spans: [] }]));
  assert.equal(target.state.doc.line(1).text, "題X太字あ");
  assert.deepEqual(target.row(1).spans, []);
  const ruby = editor([text("題"), text("")]);
  ruby.at(1, 1);
  assert.ok(insertRows(ruby, [{ text: "漢字", style: { kind: "text", depth: 0 }, spans: [{ mark: "ruby", from: 0, to: 2, value: "かんじ" }] }]));
  assert.equal(ruby.state.doc.line(1).text, "題｜漢字《かんじ》");
});

test("壊れたクリップボードの行は使わず、メモリ上のコピーに戻る", () => {
  const source = editor([text("題"), { text: "太字", style: { kind: "text", depth: 0 }, spans: [{ mark: "bold", from: 0, to: 2, value: true }] }]);
  const line = source.state.doc.line(2);
  rememberCopy(source.state, line.from, line.to, line.text);
  try {
    for (const rows of [[{ text: line.text, spans: {} }], [{ text: line.text, spans: [{ mark: "zzz", from: 0, to: 1, value: true }] }], [{ text: line.text, style: { kind: "text", depth: "1" } }]]) {
      const payload = JSON.stringify({ text: line.text, rows });
      const event = { clipboardData: { getData: (type: string) => type === rowsType ? payload : line.text }, preventDefault() {} } as unknown as ClipboardEvent;
      const target = editor([text("題"), text("")]);
      target.at(2, 0);
      assert.ok(pasteRich(event, target));
      assert.ok(target.row(2).spans.some(span => span.mark === "bold"));
    }
  } finally { forgetCopy(); }
});

test("moveSection carries a heading with the rows and lower headings under it, to before another heading or the end, and can change its level", () => {
  const h = (label: string, level: number): Row => ({ text: label, style: { kind: "heading", depth: 0, level } });
  const labels = (view: EditorView & TestView) => rows(view).map(([label]) => label);
  const levels = (view: EditorView & TestView) => rows(view).filter(([, , kind]) => kind === "heading").map(([label], i) => {
    const row = Array.from({ length: view.state.doc.lines }, (_, n) => view.row(n + 1)).find(r => r.text === label)!;
    return `${label}${row.style.level ?? 1}`;
  });
  const make = () => editor([text("Title"), h("A", 1), text("a"), h("A1", 2), text("a1"), h("B", 1), text("b"), h("C", 1)], "prose");
  const move = (view: EditorView & TestView, source: number, gap: number, level?: number) =>
    moveSection(view, collectHeadings(view.state), source, gap, level);

  let view = make();
  assert.equal(move(view, 0, 3), true);
  assert.deepEqual(labels(view), ["Title", "B", "b", "A", "a", "A1", "a1", "C"], "A とその下の A1 が C の前へ");
  assert.equal(view.state.doc.lineAt(view.state.selection.main.head).text, "A", "移した見出しにカーソルが付く");

  view = make();
  assert.equal(move(view, 0, 4), true, "末尾へ");
  assert.deepEqual(labels(view), ["Title", "B", "b", "C", "A", "a", "A1", "a1"]);

  view = make();
  assert.equal(move(view, 1, 0), true, "A1 を A の前へ");
  assert.deepEqual(labels(view), ["Title", "A1", "a1", "A", "a", "B", "b", "C"]);

  view = make();
  assert.equal(move(view, 0, 2), false, "いまと同じ位置・同じ段階なら動かさない");
  assert.equal(move(view, 0, 1), false, "自分の節の中には移せない");

  view = make();
  assert.equal(move(view, 2, 3, 2), true, "B を C の前のまま、段階を2へ(A の子になる)");
  assert.deepEqual(levels(view), ["A1", "A12", "B2", "C1"]);

  view = make();
  assert.equal(move(view, 0, 2, 3), false, "節の中でいちばん深い見出しが3を超える段階には下げない");
  assert.equal(move(view, 0, 2, 2), true, "A とその下の A1 をそろえて1段下げる");
  assert.deepEqual(levels(view), ["A2", "A13", "B1", "C1"]);
});

test("moveSections moves several sections together, in text order, and keeps sections inside a selected section with it", () => {
  const h = (label: string, level: number): Row => ({ text: label, style: { kind: "heading", depth: 0, level } });
  const labels = (view: EditorView & TestView) => rows(view).map(([label]) => label);
  // A, B, B1(Bの中), C, D
  const make = () => editor([text("Title"), h("A", 1), text("a"), h("B", 1), h("B1", 2), text("b1"), h("C", 1), text("c"), h("D", 1)], "prose");
  const move = (view: EditorView & TestView, sources: number[], gap: number, level?: number) =>
    moveSections(view, collectHeadings(view.state), sources, gap, level);

  let view = make();
  assert.equal(move(view, [0, 3], 4), true, "A と C を D の前へ(間の B は残る)");
  assert.deepEqual(labels(view), ["Title", "B", "B1", "b1", "A", "a", "C", "c", "D"]);
  assert.equal(view.state.doc.lineAt(view.state.selection.main.head).text, "A", "先頭の見出しにカーソルが付く");

  view = make();
  assert.equal(move(view, [1, 2], 0), true, "B と、中の B1 も選んでいても、B の節として1回だけ動く");
  assert.deepEqual(labels(view), ["Title", "B", "B1", "b1", "A", "a", "C", "c", "D"]);

  view = make();
  assert.equal(move(view, [0, 2], 4), true, "A と、B の中の B1 を選ぶと、B は残して A と B1 だけが動く");
  assert.deepEqual(labels(view), ["Title", "B", "C", "c", "A", "a", "B1", "b1", "D"]);

  view = make();
  assert.equal(move(view, [0, 1], 2), false, "続けて選んだ節の位置は変わらない");
  assert.equal(move(view, [0, 1], 1), false, "間に落とすのも同じ");
  const level = (view2: EditorView & TestView, label: string) => {
    for (let n = 1; n <= view2.state.doc.lines; n++) if (view2.row(n).text === label) return view2.row(n).style.level ?? 1;
    return 0;
  };
  assert.equal(move(view, [0, 1], 3, 2), true, "段階を2にすると、A も B も同じだけ(B1 は3に)下がる");
  assert.deepEqual([level(view, "A"), level(view, "B"), level(view, "B1")], [2, 2, 3]);

  view = make();
  assert.equal(move(view, [0, 1], 3, 3), false, "B1 が 4 になる段階には動かせない");
});

test("moveSection changes the heading level in outline mode too", () => {
  const h = (label: string, level: number): Row => ({ text: label, style: { kind: "heading", depth: 0, level } });
  const view = editor([text("Title"), h("A", 1), text("a", 1), h("B", 1)], "outline");
  assert.equal(moveSection(view, collectHeadings(view.state), 0, 0, 2), true, "その場で段階だけ変える");
  assert.equal(view.row(2).style.level, 2);
  assert.equal(view.row(3).style.depth, 1, "節の中の行はそのまま");
});

test("moveSection in outline mode shifts child headings together, moves and re-levels at once, and refuses past level 3", () => {
  const h = (label: string, level: number): Row => ({ text: label, style: { kind: "heading", depth: 0, level } });
  const view = editor([text("Title"), h("A", 1), h("A1", 2), text("a", 1), h("B", 1), text("b", 1)], "outline");
  assert.equal(moveSection(view, collectHeadings(view.state), 0, 0, 2), true);
  assert.deepEqual([2, 3].map(i => view.row(i).style.level), [2, 3], "子の見出しも同じ幅で下がる");
  assert.equal(view.row(4).style.depth, 1, "節の中の行はそのまま");
  assert.equal(moveSection(view, collectHeadings(view.state), 0, 0, 3), false, "子が3を超えるので動かさない");
  // B を A の前へ移しながら段階2にする
  assert.equal(moveSection(view, collectHeadings(view.state), 2, 0, 2), true);
  assert.deepEqual([2, 3, 4].map(i => view.row(i).text), ["B", "b", "A"], "B(と中の行)が A の前へ移る");
  assert.equal(view.row(2).style.level, 2);
});
