import assert from "node:assert/strict";
import test from "node:test";
import { SearchQuery, replaceAll, replaceNext, search, setSearchQuery } from "@codemirror/search";
import { EditorSelection, EditorState } from "@codemirror/state";
import type { TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { Row, Span } from "../src/note.ts";
import { createNote, plain, readRow } from "../src/note.ts";
import { countMatches } from "../src/search-count.ts";

const row = (text: string, spans?: Span[]): Row => ({ text, style: plain, spans });

function editor(rows: Row[]) {
  const { doc, extension } = createNote(rows);
  const view = {
    state: EditorState.create({ doc, extensions: [extension, search()] }),
    dispatch(...specs: TransactionSpec[]) { view.state = view.state.update(...specs).state; },
  };
  return view as unknown as EditorView;
}

const query = (view: EditorView, options: ConstructorParameters<typeof SearchQuery>[0]) => view.dispatch({ effects: setSearchQuery.of(new SearchQuery(options)) });

test("matches are counted with the selected one numbered, and invalid regexes find nothing", () => {
  const view = editor([row("Title"), row("cat Cat cat")]);
  query(view, { search: "cat", caseSensitive: true });
  assert.deepEqual(countMatches(view.state), { total: 2, index: 0, capped: false });
  query(view, { search: "cat", wholeWord: true });
  assert.equal(countMatches(view.state).total, 3);
  const second = view.state.doc.line(2).from + 4;
  view.dispatch({ selection: EditorSelection.range(second, second + 3) });
  assert.equal(countMatches(view.state).index, 2);
  query(view, { search: "(", regexp: true });
  assert.equal(countMatches(view.state).total, 0);
});

test("moving the selection reuses the matches, and editing the document counts them again", () => {
  const view = editor([row("Title"), row("cat cat cat")]);
  query(view, { search: "cat" });
  const start = view.state.doc.line(2).from;
  for (const [offset, index] of [[8, 3], [0, 1], [4, 2], [1, 0]] as const) {
    view.dispatch({ selection: EditorSelection.range(start + offset, start + offset + (index ? 3 : 2)) });
    assert.equal(countMatches(view.state).index, index);
  }
  view.dispatch({ changes: { from: start, insert: "cat " } });
  assert.equal(countMatches(view.state).total, 4);
});

test("replacing keeps the bold of the replaced text but not links or ruby", () => {
  const view = editor([row("Title"), row("say hello and hello", [
    { mark: "bold", from: 4, to: 9, value: true },
    { mark: "ruby", from: 14, to: 19, value: "ろ" },
  ])]);
  query(view, { search: "hello", replace: "bye" });
  replaceNext(view);
  view.dispatch({ userEvent: "noop" });
  assert.equal(view.state.doc.line(2).text.startsWith("say bye"), false);
  replaceAll(view);
  assert.equal(readRow(view.state, 2).text, "say bye and bye");
  assert.deepEqual(readRow(view.state, 2).spans, [{ mark: "bold", from: 4, to: 7, value: true }]);
});

test("regex replacement uses capture groups and spans lines through one change", () => {
  const view = editor([row("Title"), row("a1 b22"), row("c333")]);
  query(view, { search: "([a-z])(\\d+)", replace: "$2$1", regexp: true });
  replaceAll(view);
  assert.equal(view.state.doc.toString(), "Title\n1a 22b\n333c");
});
