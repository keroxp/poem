import assert from "node:assert/strict";
import test from "node:test";
import { EditorState } from "@codemirror/state";
import type { TransactionSpec } from "@codemirror/state";
import type { Row, RowStyle } from "../src/note.ts";
import { createNote, note, plain } from "../src/note.ts";
import { firstEmptyTopic } from "../src/decorations.ts";
import { collectHeadings, patchHeadings } from "../src/outline-view.ts";

const row = (text: string, style: RowStyle = plain): Row => ({ text, style });

function stateOf(rows: Row[]) {
  const { doc, extension } = createNote(rows);
  return EditorState.create({ doc, extensions: [extension] });
}

test("headings are the plain root lines after the title, skipping empty, nested, quote and code rows", () => {
  const state = stateOf([
    row("Title"),
    row("First"),
    row("child", { kind: "text", depth: 1 }),
    row(""),
    row("quoted", { kind: "quote", depth: 0 }),
    row("Second "),
    row("code", { kind: "code", depth: 0 }),
  ]);
  const line = (from: number) => state.doc.lineAt(from).number;
  assert.deepEqual(collectHeadings(state).map(({ from, text }) => [line(from), text]), [[2, "First"], [6, "Second"]]);
});

test("patching after edits matches a full scan", () => {
  let state = stateOf([
    row("Title"),
    row("First"),
    row("child", { kind: "text", depth: 1 }),
    row("Second"),
    row("quoted", { kind: "quote", depth: 0 }),
    row("Third"),
  ]);
  let headings = collectHeadings(state);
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

test("the topic placeholder goes on the first empty root line, only while there is no topic", () => {
  const rowsOf = (...texts: Row[]) => { const state = stateOf([row("Title"), ...texts]); return firstEmptyTopic(state, state.field(note).rows); };
  const empty = row("");
  assert.equal(rowsOf(row("child", { kind: "text", depth: 1 }), row("", { kind: "text", depth: 1 }), row("", { kind: "quote", depth: 0 }), empty, empty), 5);
  assert.equal(rowsOf(empty, row("Topic")), 0);
  assert.equal(rowsOf(row("  "), empty), 3);
  assert.equal(rowsOf(), 0);
  const child = row("child", { kind: "text", depth: 1 });
  assert.equal(rowsOf(child, empty, empty), 4);
  assert.equal(rowsOf(child, empty), 3);
});
