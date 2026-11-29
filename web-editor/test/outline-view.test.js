import assert from "node:assert/strict";
import test from "node:test";
import { EditorState } from "@codemirror/state";
import { createNote, plain } from "../src/note.js";
import { collectHeadings } from "../src/outline-view.js";

const row = (text, style = plain) => ({ text, style });

test("headings are the plain root lines after the title, skipping empty, nested, quote and code rows", () => {
  const { doc, extension } = createNote([
    row("Title"),
    row("First"),
    row("child", { kind: "text", depth: 1 }),
    row(""),
    row("quoted", { kind: "quote", depth: 0 }),
    row("Second "),
    row("code", { kind: "code", depth: 0 }),
  ]);
  const state = EditorState.create({ doc, extensions: [extension] });
  assert.deepEqual(collectHeadings(state).map(({ line, text }) => [line, text]), [[2, "First"], [6, "Second"]]);
});
