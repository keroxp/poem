import { EditorSelection } from "@codemirror/state";
import {
  lineSelection, plain, readRow, readRows, replaceRows, selectionOffsets, sliceRow, styleAt,
} from "./note.js";
import { nextWordEnd, wordAt, wordRangeAt } from "./words.js";

const emptyRow = (style = plain) => ({ text: "", style });

function subtreeEnd(state, number) {
  const depth = styleAt(state, number).depth;
  let end = number + 1;
  while (end <= state.doc.lines && styleAt(state, end).depth > depth) end++;
  return end;
}

function blockEnd(state, number) {
  const { depth, kind } = styleAt(state, number);
  let end = number + 1;
  while (end <= state.doc.lines) {
    const next = styleAt(state, end);
    if (next.depth !== depth || next.kind !== kind) break;
    end++;
  }
  return end;
}

function withDepth(row, delta) {
  const depth = row.style.depth + delta;
  return { ...row, style: { ...row.style, depth, number: depth ? row.style.number : undefined } };
}

const rowLength = rows => rows.reduce((length, row) => length + row.text.length + 1, 0);
const shiftOffsets = (offsets, distance) => offsets.map(offset => offset + distance);

function placeCursor(view, number) {
  view.dispatch({ selection: { anchor: view.state.doc.line(number).from }, scrollIntoView: true });
  return true;
}

function toBody(view) {
  return view.state.doc.lines > 1 ? placeCursor(view, 2) : replaceRows(view, 2, 2, [emptyRow()]);
}

function single(view) {
  return !view.compositionStarted && view.state.selection.ranges.length === 1;
}

export function indent(view, delta, tab = false) {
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

function splitBodyRow(view, number, atEnd = false) {
  const { state } = view;
  const line = state.doc.line(number);
  const { main } = state.selection;
  const row = readRow(state, number);
  const from = atEnd ? line.length : main.from - line.from;
  const to = atEnd ? line.length : main.to - line.from;
  const before = sliceRow(row, 0, from);
  const following = sliceRow(row, to);
  if (row.style.kind === "text" && row.style.depth === 0 && row.text.length) {
    following.style = { ...plain, depth: 1 };
  } else if (row.style.number !== undefined) {
    following.style = { ...row.style, number: row.style.number + 1 };
  }
  return replaceRows(view, number, number + 1, [before, following], [from + 1, from + 1]);
}

export function enter(view) {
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

function afterBlock(view, first) {
  const { state } = view;
  const after = blockEnd(state, first);
  const depth = styleAt(state, first).depth;
  if (after <= state.doc.lines && !state.doc.line(after).length) {
    const next = styleAt(state, after);
    if (next.kind === "text" && next.depth === depth && next.number === undefined) return placeCursor(view, after);
  }
  return replaceRows(view, after, after, [emptyRow({ ...plain, depth })]);
}

export function commandEnter(view) {
  if (!single(view)) return !view.compositionStarted;
  const { state } = view;
  const [first] = lineSelection(state);
  if (first === 1) return toBody(view);
  const style = styleAt(state, first);
  if (style.kind !== "text") return afterBlock(view, first);
  const line = state.doc.line(first);
  if (!style.depth) return line.length ? splitBodyRow(view, first, true) : true;
  if (style.depth !== 1) return true;

  let parent = first - 1;
  while (parent > 1 && styleAt(state, parent).depth) parent--;
  if (parent === 1 || styleAt(state, parent).kind !== "text") return true;
  const after = subtreeEnd(state, first);
  if (line.length) return replaceRows(view, after, after, [emptyRow()]);
  const children = readRows(state, first + 1, after).map(row => withDepth(row, -1));
  return replaceRows(view, first, after, [emptyRow(), ...children]);
}

export function backspace(view) {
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

export function arrange(view, down, duplicate = false) {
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

export function insertCode(view) {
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

const kinds = ["text", "quote", "code"];

function changeKind(view, next, { uniform = false, skipCode = false } = {}) {
  const { state } = view;
  const [start, last] = lineSelection(state);
  const first = Math.max(start, 2);
  if (first > last) return true;
  const rows = readRows(state, first, last + 1);
  const depth = rows[0].style.depth;
  const replacement = rows.map(row => skipCode && row.style.kind === "code" ? row : ({
    ...row,
    style: { kind: next, depth: uniform && next !== "text" ? depth : row.style.depth,
      number: uniform && next !== "text" ? undefined : row.style.number },
  }));
  return replaceRows(view, first, last + 1, replacement, selectionOffsets(state, first));
}

export function cycleKind(view, backward = false) {
  if (!single(view)) return !view.compositionStarted;
  const { state } = view;
  const [first] = lineSelection(state);
  if (state.doc.lines === 1) return true;
  const kind = styleAt(state, Math.max(2, first)).kind;
  return changeKind(view, kinds[(kinds.indexOf(kind) + (backward ? 2 : 1)) % 3], { uniform: true });
}

export function quote(view) {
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

// カーソル行を選び、行全体が選ばれている状態で続けて呼ぶと次の行を1行ずつ足す。
export function selectLines(view) {
  if (view.compositionStarted) return false;
  const { state } = view;
  const { doc, selection: { main } } = state;
  const [first, last] = lineSelection(state);
  const start = doc.line(first).from;
  const end = last < doc.lines ? doc.line(last + 1).from : doc.length;
  const whole = !main.empty && main.from === start && main.to === end;
  const target = whole && last < doc.lines
    ? (last + 1 < doc.lines ? doc.line(last + 2).from : doc.length) : end;
  view.dispatch({ selection: EditorSelection.range(start, target), scrollIntoView: true });
  return true;
}

function* occurrences(doc, phrase, from, to) {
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

export function selectAllMatches(view) {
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

function parentLine(state, number) {
  const depth = styleAt(state, number).depth;
  if (!depth) return 0;
  let parent = number - 1;
  while (parent > 1 && styleAt(state, parent).depth >= depth) parent--;
  return parent;
}

// 単語を選び、続けて押すと後ろへ単語(セグメント)を1つずつ足す。行末まで届いたら
// 行 → 子孫を含む項目 → 親の項目 … → 文書全体 の順に広げる。
export function growSelection(view) {
  if (view.compositionStarted) return false;
  const { state } = view;
  const { doc } = state;
  const { from, to } = state.selection.main;
  const line = doc.lineAt(from);
  if (from < to && to < line.to && doc.lineAt(to).number === line.number) {
    const end = line.from + nextWordEnd(line.text, to - line.from);
    view.dispatch({ selection: EditorSelection.range(from, end), scrollIntoView: true });
    return true;
  }
  const candidates = [];
  const word = wordAt(line.text, from - line.from);
  if (word) candidates.push([line.from + word.from, line.from + word.to]);
  candidates.push([line.from, line.to]);
  for (let number = line.number; number; number = parentLine(state, number)) {
    candidates.push([doc.line(number).from, doc.line(subtreeEnd(state, number) - 1).to]);
  }
  candidates.push([0, doc.length]);
  const next = candidates
    .filter(([start, end]) => start <= from && end >= to && (start < from || end > to))
    .sort((a, b) => a[1] - a[0] - (b[1] - b[0]))[0];
  if (next) view.dispatch({ selection: EditorSelection.range(next[0], next[1]), scrollIntoView: true });
  return true;
}
