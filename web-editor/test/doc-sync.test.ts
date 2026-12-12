import assert from "node:assert/strict";
import test from "node:test";
import { redo, undo } from "@codemirror/commands";
import type { EditorState, Transaction, TransactionSpec } from "@codemirror/state";
import { EditorSelection } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { createModel, editorState, mirrorSpec, modeTransaction, needsSync, record, runOnModel } from "../src/doc-sync.ts";
import { format } from "../src/inline.ts";
import type { Row } from "../src/note.ts";
import { modeOf, plain, readRow, readRows } from "../src/note.ts";
import { enter, indent } from "../src/outline.ts";

interface Editor {
  state: EditorState;
  dispatch(spec: TransactionSpec | Transaction): void;
  at(line: number, from: number, to?: number): void;
  type(value: string): void;
}
// 編集コマンドには state と dispatch だけを使うので、エディタの代わりに渡す。
const asView = (editor: Editor) => editor as unknown as EditorView;

const text = (value: string, depth = 0): Row => ({ text: value, style: { ...plain, depth } });

// 正本と2つのエディタ。エディタの取引は正本と相手へ写す。
function workspace(rows: Row[]) {
  let model = createModel(rows);
  const editors: Editor[] = [];
  const make = () => {
    const editor = {
      state: editorState(model, []),
      dispatch(spec: TransactionSpec | Transaction) {
        const tr = "startState" in spec ? spec : editor.state.update(spec);
        editor.state = tr.state;
        if (!needsSync(tr)) return;
        model = record(model, tr);
        for (const other of editors) if (other !== editor) other.state = other.state.update(mirrorSpec(tr, other.state)).state;
      },
      at(line: number, from: number, to = from) {
        const start = editor.state.doc.line(line).from;
        editor.dispatch({ selection: EditorSelection.range(start + from, start + to) });
      },
      type(value: string) { editor.dispatch({ ...editor.state.replaceSelection(value), userEvent: "input.type" }); },
    };
    editors.push(editor);
    return editor;
  };
  const left = make(), right = make();
  const history = (command: typeof undo, editor: Editor) => {
    const tr = runOnModel(model, command);
    if (!tr) return false;
    model = tr.state;
    for (const target of editors) {
      const spec = mirrorSpec(tr, target.state);
      target.state = target.state.update(target === editor && tr.selection ? { ...spec, selection: tr.selection } : spec).state;
    }
    return true;
  };
  // 文書のモードを変える(取り消しの履歴には入れない)。
  const setMode = (mode: "outline" | "prose") => {
    const tr = modeTransaction(model, mode);
    model = tr.state;
    for (const target of editors) target.state = target.state.update(mirrorSpec(tr, target.state)).state;
  };
  return { left, right, setMode, model: () => model, undo: (e: Editor) => history(undo, e), redo: (e: Editor) => history(redo, e) };
}

const snapshot = (state: EditorState) => readRows(state, 1, state.doc.lines + 1);

test("edits in one editor appear in the other editor and in the model", () => {
  const w = workspace([text("Title"), text("Heading"), text("Item", 1)]);
  w.left.at(2, 7);
  enter(asView(w.left));
  w.left.type("Child");
  w.right.at(3, 4);
  indent(asView(w.right), 1);
  w.right.at(1, 0, 5);
  format(asView(w.right), "bold");
  for (const state of [w.right.state, w.model()]) assert.deepEqual(snapshot(state), snapshot(w.left.state));
  assert.equal(readRow(w.left.state, 3).text, "Child");
});

test("typing with a pending style in one editor keeps both editors identical", () => {
  const w = workspace([text("Title"), text("Body")]);
  w.left.at(2, 4);
  format(asView(w.left), "bold");
  w.left.type("!!");
  assert.equal(readRow(w.left.state, 2).spans.length, 1);
  assert.deepEqual(snapshot(w.right.state), snapshot(w.left.state));
});

test("undo and redo are shared by the document and keep each editor's selection valid", () => {
  const w = workspace([text("Title"), text("Body")]);
  w.left.at(2, 4);
  w.left.type(" one");
  w.right.at(1, 5);
  w.right.type(" two");
  assert.equal(w.left.state.doc.toString(), "Title two\nBody one");
  w.undo(w.left);
  assert.equal(w.left.state.doc.toString(), "Title\nBody one");
  assert.equal(w.right.state.doc.toString(), "Title\nBody one");
  w.undo(w.right);
  assert.equal(w.right.state.doc.toString(), "Title\nBody");
  w.redo(w.left);
  assert.equal(w.left.state.doc.toString(), "Title\nBody one");
  assert.equal(w.right.state.doc.toString(), w.left.state.doc.toString());
  assert.ok(w.right.state.selection.main.head <= w.right.state.doc.length);
});

test("undoing an outline change restores rows in every editor", () => {
  const w = workspace([text("Title"), text("Heading"), text("Item", 1)]);
  w.right.at(3, 0);
  indent(asView(w.right), 1);
  w.undo(w.left);
  assert.deepEqual(readRow(w.left.state, 3).style, { kind: "text", depth: 1 });
  assert.deepEqual(snapshot(w.right.state), snapshot(w.left.state));
});

test("undo restores the selection from before the edit, even after moving the cursor without editing", () => {
  const w = workspace([text("Title"), text("Body"), text("More")]);
  w.left.at(1, 5);
  w.left.type("abc");
  w.left.at(3, 4);
  w.left.type("x");
  w.undo(w.left);
  assert.equal(w.left.state.doc.toString(), "Titleabc\nBody\nMore");
  assert.equal(w.left.state.selection.main.head, w.left.state.doc.line(3).to);
});

test("an edit in one editor keeps a pending style in the other editor", () => {
  const w = workspace([text("Title"), text("Body"), text("More")]);
  w.right.at(3, 4);
  format(asView(w.right), "bold");
  w.left.at(2, 4);
  w.left.type("!");
  w.right.type("B");
  assert.deepEqual(readRow(w.right.state, 3).spans.map(span => span.mark), ["bold"]);
  assert.deepEqual(snapshot(w.left.state), snapshot(w.right.state));
});

test("switching the document mode reaches every editor and the model, stays out of the undo history, and survives new editors", () => {
  const w = workspace([text("Title"), text("Heading")]);
  w.left.at(2, 7);
  w.left.type("!");
  const tr = modeTransaction(w.model(), "prose");
  assert.equal(modeOf(tr.state), "prose");
  assert.equal(needsSync(tr), false);
  for (const editor of [w.left, w.right]) editor.state = editor.state.update(mirrorSpec(tr, editor.state)).state;
  assert.deepEqual([modeOf(w.left.state), modeOf(w.right.state)], ["prose", "prose"]);
  assert.equal(modeOf(editorState(tr.state, [])), "prose");
  assert.equal(modeOf(createModel([{ text: "" }], "prose")), "prose");
  assert.equal(modeOf(createModel([{ text: "" }])), "outline");
  // モードを変えてから取り消すと、直前の入力だけが戻り、モードはそのまま。
  w.setMode("prose");
  assert.equal(w.undo(w.left), true);
  assert.equal(w.left.state.doc.line(2).text, "Heading");
  assert.deepEqual([modeOf(w.model()), modeOf(w.left.state), modeOf(w.right.state)], ["prose", "prose", "prose"]);
});
