import assert from "node:assert/strict";
import test from "node:test";
import { ChangeSet, EditorSelection, EditorState } from "@codemirror/state";
import type { Transaction, TransactionSpec } from "@codemirror/state";
import type { DecorationSet, EditorView } from "@codemirror/view";
import { Decoration } from "@codemirror/view";
import type { Finding, Rule } from "../src/notation-findings.ts";
import { followFindings, isShown, lineSpans, listedFinding, recheckFindings, restyledRanges, scanPlan } from "../src/notation-findings.ts";
import type { Row } from "../src/note.ts";
import { createNote, note, plain, replaceRows } from "../src/note.ts";
import { enter } from "../src/outline.ts";

const rule: Rule = { actual: "子供", replacement: "子ども" };
const mark = Decoration.mark({ class: "notation-warning", rule });

function findingsIn(doc: string, word = rule.actual): DecorationSet {
  const ranges = [];
  for (let at = doc.indexOf(word); at >= 0; at = doc.indexOf(word, at + 1)) ranges.push(mark.range(at, at + word.length));
  return Decoration.set(ranges);
}

const positions = (set: DecorationSet) => {
  const result: [number, number][] = [];
  set.between(0, 1e9, (from, to) => { result.push([from, to]); });
  return result;
};

function editor(rows: Row[]) {
  const { doc, extension } = createNote(rows);
  const transactions: Transaction[] = [];
  const view = {
    state: EditorState.create({ doc, extensions: [extension] }),
    dispatch(spec: TransactionSpec) {
      const tr = view.state.update(spec);
      transactions.push(tr);
      view.state = tr.state;
    },
    transactions,
  };
  return view as unknown as EditorView & { transactions: Transaction[] };
}

test("findings follow edits elsewhere and drop when their own text is edited", () => {
  const doc = "題\n子供と歩く";
  const set = findingsIn(doc);
  const before = ChangeSet.of({ from: 2, insert: "今日、" }, doc.length);
  assert.deepEqual(positions(followFindings(set, before)), [[5, 7]]);
  const inside = ChangeSet.of({ from: 3, insert: "の" }, doc.length);
  assert.deepEqual(positions(followFindings(set, inside)), []);
  const after = ChangeSet.of({ from: 4, insert: "x" }, doc.length);
  assert.deepEqual(positions(followFindings(set, after)), [[2, 4]]);
});

test("the list maps its stored positions, the tooltip passes current ones", () => {
  const doc = "題\n子供と歩く";
  const shown = findingsIn(doc);
  const listed: Finding = { ...rule, from: 2, to: 4 };
  const changes = ChangeSet.of({ from: 2, insert: "今日、" }, doc.length);
  const followed = followFindings(shown, changes);
  // 一覧の項目は一覧を作った時点の位置なので、編集に合わせてずらすと一致する。
  assert.ok(isShown(followed, listedFinding(listed, changes)));
  assert.ok(!isShown(followed, listed));
  // ツールチップの指摘は表示中の装飾から取るので、そのままで一致し、ずらすと外れる。
  const tooltip: Finding = { ...rule, from: 5, to: 7 };
  assert.ok(isShown(followed, tooltip));
  assert.ok(!isShown(followed, listedFinding(tooltip, changes)));
});

test("list line numbers stay in range after a large deletion at the end", () => {
  const doc = "題\n本文\n" + "子供\n".repeat(50);
  const listed: Finding = { ...rule, from: doc.lastIndexOf("子供"), to: doc.lastIndexOf("子供") + 2 };
  const changes = ChangeSet.of({ from: 5, to: doc.length }, doc.length);
  const after = EditorState.create({ doc: doc.slice(0, 5) }).doc;
  assert.equal(after.lineAt(listedFinding(listed, changes).from).number, 3);
});

test("findings drop when their text becomes code or their line stops being body text", () => {
  const rows: Row[] = [
    { text: "題" },
    { text: "子供と子供", spans: [{ mark: "code", from: 3, to: 5, value: true }] },
    { text: "子供の引用", style: { ...plain, kind: "quote" } },
  ];
  const { doc, extension } = createNote(rows);
  const state = EditorState.create({ doc, extensions: [extension] });
  const set = findingsIn(doc.toString());
  assert.deepEqual(positions(recheckFindings(set, state)), [[2, 4]]);
});

test("recheck limited to the changed lines leaves other findings alone", () => {
  const rows: Row[] = [
    { text: "題" },
    { text: "子供と子供", spans: [{ mark: "code", from: 3, to: 5, value: true }] },
    { text: "子供の引用", style: { ...plain, kind: "quote" } },
  ];
  const { doc, extension } = createNote(rows);
  const state = EditorState.create({ doc, extensions: [extension] });
  const set = findingsIn(doc.toString());
  // 2行目だけを調べると、3行目(引用)の指摘は調べないので残る。
  const first = state.doc.line(2);
  assert.deepEqual(positions(recheckFindings(set, state, [[first.from, first.to]])), [[2, 4], [state.doc.line(3).from, state.doc.line(3).from + 2]]);
  assert.equal(recheckFindings(set, state, []), set);
});

test("restyledRanges finds only the lines whose body-text status or code decoration changed", () => {
  const rows: Row[] = [{ text: "題" }, { text: "子供" }, { text: "子供" }, { text: "子供" }];
  const view = editor(rows);
  const before = view.state.field(note);
  const { doc, extension } = createNote([{ text: "題" }, { text: "子供" }, { text: "子供", style: { ...plain, kind: "quote" } }, { text: "子供", spans: [{ mark: "code", from: 0, to: 2, value: true }] }]);
  const after = EditorState.create({ doc, extensions: [extension] }).field(note);
  const spans = lineSpans(doc, restyledRanges(before, after, ChangeSet.empty(doc.length)));
  assert.deepEqual(spans, [[doc.line(3).from, doc.line(4).to]]);
});

test("scanPlan keeps findings outside the dirty lines, shifted by the edits since the baseline", () => {
  const before = EditorState.create({ doc: "題\n子供\n子供\n子供" });
  const baseline = findingsIn(before.doc.toString());
  // 2行目の先頭に1文字足す。3・4行目の指摘は1つ後ろへずれ、2行目だけ検査し直す。
  const changes = before.update({ changes: { from: 2, insert: "あ" } }).changes;
  const doc = changes.apply(before.doc);
  const line = doc.line(2);
  const plan = scanPlan(doc, baseline, changes, [[line.from, line.to]]);
  assert.deepEqual(plan.spans, [[line.from, line.to]]);
  assert.deepEqual(positions(plan.retained), [[doc.line(3).from, doc.line(3).from + 2], [doc.line(4).from, doc.line(4).from + 2]]);
  // baseline がなければ本文全体を検査し、タイトル行は含めない。
  assert.deepEqual(scanPlan(doc, undefined, undefined, []).spans, [[doc.line(1).to + 1, doc.length]]);
  // タイトル行だけが変わったときは検査する範囲がない。
  assert.deepEqual(scanPlan(doc, baseline, undefined, [[0, doc.line(1).to]]).spans, []);
});

test("Enter inside a line only inserts the line break", () => {
  const view = editor([{ text: "題" }, { text: "子供と歩いた" }]);
  view.dispatch({ selection: EditorSelection.cursor(view.state.doc.line(2).to) });
  enter(view);
  const ranges: number[][] = [];
  view.transactions.at(-1)!.changes.iterChanges((fromA, toA, fromB, toB, inserted) => ranges.push([fromA, toA, fromB, toB, inserted.length]));
  assert.deepEqual(ranges, [[8, 8, 8, 9, 1]]);
  const set = followFindings(findingsIn("題\n子供と歩いた"), view.transactions.at(-1)!.changes);
  assert.deepEqual(positions(set), [[2, 4]]);
});

test("replacing rows does not split a surrogate pair", () => {
  const view = editor([{ text: "題" }, { text: "a😀b" }]);
  replaceRows(view, 2, 3, [{ text: "a😁b" }]);
  const ranges: number[][] = [];
  view.transactions.at(-1)!.changes.iterChangedRanges((fromA, toA) => ranges.push([fromA, toA]));
  assert.deepEqual(ranges, [[3, 5]]);
  assert.equal(view.state.doc.line(2).text, "a😁b");
});
