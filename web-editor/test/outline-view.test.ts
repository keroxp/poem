import assert from "node:assert/strict";
import test from "node:test";
import { EditorState } from "@codemirror/state";
import type { TransactionSpec } from "@codemirror/state";
import type { Row, RowStyle } from "../src/note.ts";
import { createNote, noteMode, plain } from "../src/note.ts";
import { collectHeadings, patchHeadings } from "../src/outline-view.ts";

const row = (text: string, style: RowStyle = plain): Row => ({ text, style });
const topic = (text: string): Row => row(text, { kind: "heading", depth: 0, level: 1 });

function stateOf(rows: Row[]) {
  const { doc, extension } = createNote(rows);
  return EditorState.create({ doc, extensions: [extension] });
}

test("headings are the heading rows after the title, skipping empty ones and paragraphs, lists, quotes and code", () => {
  const state = stateOf([
    row("Title"),
    topic("First"),
    row("child", { kind: "text", depth: 1 }),
    topic(""),
    row("段落"),
    row("quoted", { kind: "quote", depth: 0 }),
    topic("Second "),
    row("code", { kind: "code", depth: 0 }),
  ]);
  const line = (from: number) => state.doc.lineAt(from).number;
  assert.deepEqual(collectHeadings(state).map(({ from, text }) => [line(from), text]), [[2, "First"], [7, "Second"]]);
});

test("patching after edits matches a full scan", () => {
  let state = stateOf([
    row("Title"),
    topic("First"),
    row("child", { kind: "text", depth: 1 }),
    topic("Second"),
    row("quoted", { kind: "quote", depth: 0 }),
    topic("Third"),
  ]);
  let headings = collectHeadings(state);
  assert.equal(headings.length, 3);
  const edits: ((current: EditorState) => TransactionSpec)[] = [
    () => ({ changes: { from: 0, insert: "x" } }),
    (current) => ({ changes: { from: current.doc.line(2).to, insert: "!" } }),
    (current) => ({ changes: { from: current.doc.line(2).to, insert: "\nInserted" } }),
    (current) => ({ changes: { from: current.doc.line(4).from, to: current.doc.line(5).to } }),
    (current) => ({ changes: { from: current.doc.line(3).from, insert: "\n\n" } }),
    (current) => ({ changes: { from: current.doc.line(2).from, to: current.doc.length } }),
    (current) => ({ changes: { from: current.doc.length, insert: "\nTail\nMore" } }),
  ];
  for (const edit of edits) {
    const transaction = state.update(edit(state));
    state = transaction.state;
    headings = patchHeadings(headings, transaction.changes, state);
    assert.deepEqual(headings, collectHeadings(state));
  }
});

test("both modes list only heading rows, with their level, and patch them on edits", () => {
  const h = (level: number): RowStyle => ({ kind: "heading", depth: 0, level });
  const { doc, extension } = createNote([row("Title"), row("段落"), row("一", h(1)), row("本文"), row("二", h(2)), row("", h(3))]);
  const state = EditorState.create({ doc, extensions: [extension, noteMode.init(() => "prose")] });
  const headings = collectHeadings(state);
  assert.deepEqual(headings.map(item => [item.text, item.level]), [["一", 1], ["二", 2]]);
  const tr = state.update({ changes: { from: state.doc.line(5).to, insert: "節" } });
  assert.deepEqual(patchHeadings(headings, tr.changes, tr.state).map(item => [item.text, item.level]), [["一", 1], ["二節", 2]]);
});

