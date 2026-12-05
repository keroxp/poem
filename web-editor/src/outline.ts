import type { EditorState, Text } from "@codemirror/state";
import { EditorSelection } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { Row, RowKind, RowStyle } from "./note.ts";
import {
  lineSelection, plain, readRow, readRows, replaceRows, selectionOffsets, sliceRow, styleAt,
} from "./note.ts";
import { wordEndAfter, wordRangeAt, wordStartAfter, wordStartBefore } from "./words.ts";

const emptyRow = (style: RowStyle = plain): Required<Row> => ({ text: "", style, spans: [] });

function subtreeEnd(state: EditorState, number: number) {
  const depth = styleAt(state, number).depth;
  let end = number + 1;
  while (end <= state.doc.lines && styleAt(state, end).depth > depth) end++;
  return end;
}

function blockEnd(state: EditorState, number: number) {
  const { depth, kind } = styleAt(state, number);
  let end = number + 1;
  while (end <= state.doc.lines) {
    const next = styleAt(state, end);
    if (next.depth !== depth || next.kind !== kind) break;
    end++;
  }
  return end;
}

function withDepth<T extends Required<Pick<Row, "style">>>(row: T, delta: number): T {
  const depth = row.style.depth + delta;
  return { ...row, style: { ...row.style, depth, number: depth ? row.style.number : undefined } };
}

const rowLength = (rows: Row[]) => rows.reduce((length, row) => length + row.text.length + 1, 0);
const shiftOffsets = (offsets: [number, number], distance: number): [number, number] =>
  [offsets[0] + distance, offsets[1] + distance];

function placeCursor(view: EditorView, number: number) {
  view.dispatch({ selection: { anchor: view.state.doc.line(number).from }, scrollIntoView: true });
  return true;
}

function toBody(view: EditorView) {
  return view.state.doc.lines > 1 ? placeCursor(view, 2) : replaceRows(view, 2, 2, [emptyRow()]);
}

function single(view: EditorView) {
  return !view.compositionStarted && view.state.selection.ranges.length === 1;
}

export function indent(view: EditorView, delta: number, tab = false) {
  if (!single(view)) return !view.compositionStarted;
  const { state } = view;
  const [first, last] = lineSelection(state);
  if (first === 1) return tab && delta > 0 ? toBody(view) : true;
  const style = styleAt(state, first);
  if (tab && style.kind !== "text") {
    if (delta < 0) return changeKind(view, "text");
    view.dispatch({ ...state.replaceSelection("\t"), userEvent: "input.type" });
    return true;
  }
  if (delta < 0 && style.depth <= (tab ? 1 : 0)) return true;
  if (delta > 0 && style.depth > styleAt(state, first - 1).depth) return true;
  const after = subtreeEnd(state, last);
  const group = readRows(state, first, after);
  if (group.some(row => row.style.depth < style.depth)) return true;
  const shifted = group.map(row => withDepth(row, delta));
  const offsets = selectionOffsets(state, first);

  if (delta < 0 && style.depth > 1) {
    let parent = first - 1;
    while (parent > 1 && styleAt(state, parent).depth >= style.depth) parent--;
    if (parent > 1) {
      const end = subtreeEnd(state, parent);
      const remaining = readRows(state, after, end);
      return replaceRows(view, first, end, [...remaining, ...shifted], shiftOffsets(offsets, rowLength(remaining)));
    }
  }
  return replaceRows(view, first, after, shifted, offsets);
}

function splitBodyRow(view: EditorView, number: number) {
  const { state } = view;
  const line = state.doc.line(number);
  const { main } = state.selection;
  const row = readRow(state, number);
  const from = main.from - line.from;
  const to = main.to - line.from;
  const before = sliceRow(row, 0, from);
  const following = sliceRow(row, to);
  if (row.style.kind === "text" && row.style.depth === 0 && row.text.length) {
    following.style = { ...plain, depth: 1 };
  } else if (row.style.number !== undefined) {
    following.style = { ...row.style, number: row.style.number + 1 };
  }
  return replaceRows(view, number, number + 1, [before, following], [from + 1, from + 1]);
}

export function enter(view: EditorView) {
  if (!single(view)) return false;
  const { state } = view;
  const [first] = lineSelection(state);
  if (first === 1) return toBody(view);
  const line = state.doc.line(first);
  if (state.selection.main.to > line.to) return false;
  const style = styleAt(state, first);
  if (!line.length && style.kind === "text" && style.depth > 0) {
    const after = subtreeEnd(state, first);
    const rows = readRows(state, first, after).map(row => withDepth(row, -1));
    rows[0].style = { ...rows[0].style, number: undefined };
    if (style.depth === 1) rows.splice(1, 0, emptyRow());
    const caret = style.depth === 1 ? 1 : 0;
    return replaceRows(view, first, after, rows, [caret, caret]);
  }
  return splitBodyRow(view, first);
}

function afterBlock(view: EditorView, first: number) {
  const { state } = view;
  const after = blockEnd(state, first);
  const depth = styleAt(state, first).depth;
  if (after <= state.doc.lines && !state.doc.line(after).length) {
    const next = styleAt(state, after);
    if (next.kind === "text" && next.depth === depth && next.number === undefined) return placeCursor(view, after);
  }
  return replaceRows(view, after, after, [emptyRow({ ...plain, depth })]);
}

export function insertLineBelow(view: EditorView) {
  if (!single(view)) return !view.compositionStarted;
  const { state } = view;
  const [, last] = lineSelection(state);
  const style = styleAt(state, last);
  if (style.kind !== "text") return afterBlock(view, last);
  const after = last === 1 ? 2 : subtreeEnd(state, last);
  const number = style.number === undefined ? undefined : style.number + 1;
  return replaceRows(view, after, after, [emptyRow({ ...style, number })]);
}

export function backspace(view: EditorView) {
  if (!single(view)) return false;
  const { state } = view;
  const { main } = state.selection;
  if (!main.empty) return false;
  const line = state.doc.lineAt(main.head);
  if (main.head !== line.from || state.doc.lines === 1) return false;
  const style = styleAt(state, line.number);
  if (!line.length) {
    const after = subtreeEnd(state, line.number);
    let root = line.number - 1;
    if (!style.depth) while (root > 1 && styleAt(state, root).depth) root--;
    const joinsSection = !style.depth && root > 1 && styleAt(state, root).kind === "text";
    const rows = readRows(state, line.number + 1, after).map(row => joinsSection ? row : withDepth(row, -1));
    const caret = line.number === 1 || after > state.doc.lines && !rows.length ? 0 : -1;
    return replaceRows(view, line.number, after, rows, [caret, caret]);
  }
  if (line.number === 1 || !style.depth || style.kind === "code") return false;
  const before = readRow(state, line.number - 1);
  const row = readRow(state, line.number);
  const length = before.text.length;
  const merged = {
    ...before,
    text: before.text + row.text,
    spans: [...before.spans, ...row.spans.map(span => ({ ...span, from: span.from + length, to: span.to + length }))],
  };
  return replaceRows(view, line.number - 1, line.number + 1, [merged], [length, length]);
}

export function arrange(view: EditorView, down: boolean, duplicate = false) {
  if (!single(view)) return !view.compositionStarted;
  const { state } = view;
  const [first, last] = lineSelection(state);
  if (first === 1) return true;
  const after = subtreeEnd(state, last);
  const group = readRows(state, first, after);
  const offsets = selectionOffsets(state, first);
  if (duplicate) {
    const target = down ? after : first;
    return replaceRows(view, target, target, group, offsets);
  }
  const depth = group[0].style.depth;
  if (group.some(row => row.style.depth < depth)) return true;
  let neighbor = down ? after : first - 1;
  if (down && neighbor > state.doc.lines) return true;
  if (!down) while (neighbor > 1 && styleAt(state, neighbor).depth > depth) neighbor--;
  if (neighbor === 1 || styleAt(state, neighbor).depth !== depth) return true;
  if (down) {
    const end = subtreeEnd(state, neighbor);
    const adjacent = readRows(state, neighbor, end);
    return replaceRows(view, first, end, [...adjacent, ...group], shiftOffsets(offsets, rowLength(adjacent)));
  }
  const adjacent = readRows(state, neighbor, first);
  return replaceRows(view, neighbor, after, [...group, ...adjacent], offsets);
}

export function insertCode(view: EditorView) {
  if (!single(view)) return !view.compositionStarted;
  const { state } = view;
  const [first] = lineSelection(state);
  const style = styleAt(state, first);
  if (style.kind === "code") return afterBlock(view, first);
  const row = emptyRow({ kind: "code", depth: style.depth });
  if (first === 1) return replaceRows(view, 2, 2, [row]);
  const after = subtreeEnd(state, first);
  if (!state.doc.line(first).length && after === first + 1) return replaceRows(view, first, after, [row]);
  return replaceRows(view, after, after, [row]);
}

const kinds: RowKind[] = ["text", "quote", "code"];

function changeKind(view: EditorView, next: RowKind, { uniform = false, skipCode = false } = {}) {
  const { state } = view;
  const [start, last] = lineSelection(state);
  const first = Math.max(start, 2);
  if (first > last) return true;
  const rows = readRows(state, first, last + 1);
  const depth = rows[0].style.depth;
  const replacement = rows.map(row => skipCode && row.style.kind === "code" ? row : ({
    ...row,
    // コード行は装飾を保存できないので、コードにする行の装飾は取り除く。
    spans: next === "code" ? [] : row.spans,
    style: { kind: next, depth: uniform && next !== "text" ? depth : row.style.depth,
      number: uniform && next !== "text" ? undefined : row.style.number },
  }));
  return replaceRows(view, first, last + 1, replacement, selectionOffsets(state, first));
}

export function cycleKind(view: EditorView, backward = false) {
  if (!single(view)) return !view.compositionStarted;
  const { state } = view;
  const [first] = lineSelection(state);
  if (state.doc.lines === 1) return true;
  const kind = styleAt(state, Math.max(2, first)).kind;
  return changeKind(view, kinds[(kinds.indexOf(kind) + (backward ? 2 : 1)) % 3], { uniform: true });
}

export function quote(view: EditorView) {
  if (!single(view)) return !view.compositionStarted;
  const { state } = view;
  const [first, last] = lineSelection(state);
  if (state.selection.main.empty && styleAt(state, first).kind === "quote") return afterBlock(view, first);
  let quoteAll = true;
  for (let n = Math.max(first, 2); n <= last; n++) {
    if (styleAt(state, n).kind === "text") quoteAll = false;
  }
  return changeKind(view, quoteAll ? "text" : "quote", { skipCode: true });
}

// 選択している行がすべて同じ種類(引用・コード)ならその種類を返す。
export function activeBlock(state: EditorState) {
  const [start, last] = lineSelection(state);
  const first = Math.max(start, 2);
  if (first > last) return undefined;
  const kind = styleAt(state, first).kind;
  if (kind === "text") return undefined;
  for (let n = first + 1; n <= last; n++) if (styleAt(state, n).kind !== kind) return undefined;
  return kind;
}

// ツールバー用。選択行がすでにその種類なら通常行に戻し、そうでなければ(別の種類でも)その種類に上書きする。
export function toggleBlock(view: EditorView, kind: RowKind) {
  if (view.compositionStarted) return false;
  if (!single(view)) return true;
  return changeKind(view, activeBlock(view.state) === kind ? "text" : kind);
}

function* occurrences(doc: Text, phrase: string, from: number, to: number) {
  const iter = doc.iterLines(doc.lineAt(from).number);
  let at = doc.lineAt(from).from;
  for (let row = iter.next(); !row.done && at < to; row = iter.next()) {
    const text = row.value;
    for (let index = Math.max(0, from - at); ; index += phrase.length) {
      index = text.indexOf(phrase, index);
      if (index < 0 || at + index + phrase.length > to) break;
      yield EditorSelection.range(at + index, at + index + phrase.length);
    }
    at += text.length + 1;
  }
}

export function selectAllMatches(view: EditorView) {
  if (view.compositionStarted) return false;
  const { state } = view;
  const { doc, selection } = state;
  const seed = selection.main.empty ? wordRangeAt(state, selection.main.head) : selection.main;
  if (!seed || seed.empty) return true;
  const phrase = doc.sliceString(seed.from, seed.to);
  if (phrase.includes("\n") || !phrase.trim()) return true;
  const matches = [...occurrences(doc, phrase, 0, seed.from), seed, ...occurrences(doc, phrase, seed.to, doc.length)];
  view.dispatch({ selection: EditorSelection.create(matches, matches.indexOf(seed)) });
  return true;
}

// 選択は anchor を固定し、head を動かして広げる・縮める。head が anchor を越えると反転する。
// 越える手前では一度 anchor で止まり(選択が空になる)、次の操作で反対側へ伸び始める。
function moveHead(view: EditorView, head: number, anchor: number) {
  view.dispatch({ selection: EditorSelection.range(anchor, head), scrollIntoView: true });
  return true;
}

function clampToAnchor(head: number, target: number, anchor: number) {
  return (head - anchor) * (target - anchor) < 0 ? anchor : target;
}

function nextWordEnd(doc: Text, position: number) {
  for (let line = doc.lineAt(position); ; line = doc.line(line.number + 1)) {
    const end = wordEndAfter(line.text, Math.max(0, position - line.from));
    if (end >= 0) return line.from + end;
    if (line.number === doc.lines) return doc.length;
  }
}

function nextWordStart(doc: Text, position: number) {
  for (let line = doc.lineAt(position); ; line = doc.line(line.number + 1)) {
    const start = wordStartAfter(line.text, position - line.from);
    if (start >= 0) return line.from + start;
    if (line.number === doc.lines) return doc.length;
    position = doc.line(line.number + 1).from - 1;
  }
}

function previousWordStart(doc: Text, position: number) {
  for (let line = doc.lineAt(position); ; line = doc.line(line.number - 1)) {
    const start = wordStartBefore(line.text, Math.min(line.length, position - line.from));
    if (start >= 0) return line.from + start;
    if (line.number === 1) return 0;
    position = line.from;
  }
}

// ⌘D: 単語を選び、続けて押すと書字方向(後ろ)へ単語を1つずつ広げる。
// ⇧⌘D: head を前の単語の頭へ戻して縮める。anchor を越えたら反転して前へ広げる。
// 空の選択からの ⇧⌘D は、カーソルから前の単語の頭までを反転して選ぶ。
export function stepWord(view: EditorView, forward = true) {
  if (view.compositionStarted) return false;
  const { doc, selection: { main } } = view.state;
  if (main.empty && forward) {
    const word = wordRangeAt(view.state, main.head);
    if (word) return moveHead(view, word.to, word.from);
  }
  // 前向きの選択は単語の終端へ、反転した選択は単語の始端へ head を進める。
  const target = !forward ? previousWordStart(doc, main.head)
    : main.head < main.anchor ? nextWordStart(doc, main.head) : nextWordEnd(doc, main.head);
  return moveHead(view, clampToAnchor(main.head, target, main.anchor), main.anchor);
}

const lineStartAfter = (doc: Text, position: number) => {
  const line = doc.lineAt(position);
  return line.number < doc.lines ? doc.line(line.number + 1).from : doc.length;
};
const lineStartBefore = (doc: Text, position: number) => {
  const line = doc.lineAt(position);
  return position > line.from ? line.from : line.number > 1 ? doc.line(line.number - 1).from : 0;
};

// ⌘L: 現在の行を選び、続けて押すと次の行を1行ずつ加える。
// ⇧⌘L: 行単位で縮める。anchor を越えたら反転して前の行へ広げる。
export function stepLine(view: EditorView, forward = true) {
  if (view.compositionStarted) return false;
  const { doc, selection: { main } } = view.state;
  if (main.empty && forward) {
    const line = doc.lineAt(main.head);
    return moveHead(view, lineStartAfter(doc, line.from), line.from);
  }
  const target = forward ? lineStartAfter(doc, main.head) : lineStartBefore(doc, main.head);
  return moveHead(view, clampToAnchor(main.head, target, main.anchor), main.anchor);
}
