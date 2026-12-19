import type { EditorState, Text } from "@codemirror/state";
import { EditorSelection } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { Row, RowKind, RowStyle } from "./note.ts";
import {
  lineSelection, modeOf, plain, readRow, topicStyle, readRows, replaceRows, restyleRows, selectionOffsets, sliceRow, styleAt,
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
  // アウトラインでは、本文の最初の行を空のトピック(見出し1)として作る。
  const style = modeOf(view.state) === "outline" ? topicStyle : plain;
  return view.state.doc.lines > 1 ? placeCursor(view, 2) : replaceRows(view, 2, 2, [emptyRow(style)]);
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
  const prose = modeOf(state) === "prose";
  // 文章モードでは、段落と見出しの字下げで箇条書きにする(選択した行だけを、前の行の子にはせずに項目へ変える)。
  // 階層0の段落を字上げしても何もしない。
  if (prose && !style.depth && (style.kind === "text" || style.kind === "heading")) {
    if (delta < 0) return true;
    const rows = readRows(state, first, last + 1).map(row => row.style.kind === "code" || row.style.kind === "quote" ? row : {
      ...row,
      style: { kind: "text", depth: row.style.depth + 1, number: row.style.depth ? row.style.number : undefined },
    });
    return replaceRows(view, first, last + 1, rows, selectionOffsets(state, first));
  }
  // アウトラインでは、トピック(見出し)を字下げすると、前の行の下の項目にする。
  const topic = !prose && style.kind === "heading";
  if (tab && style.kind !== "text" && !topic) {
    if (delta < 0) return changeKind(view, "text");
    view.dispatch({ ...state.replaceSelection("\t"), userEvent: "input.type" });
    return true;
  }
  // 階層1の項目を字上げすると、文章モードでは段落、アウトラインではトピック(見出し1)になる。
  if (delta < 0 && style.depth <= 0) return true;
  if (delta > 0 && style.depth > styleAt(state, first - 1).depth) return true;
  const after = subtreeEnd(state, last);
  const group = readRows(state, first, after);
  if (group.some(row => row.style.depth < style.depth)) return true;
  const shifted = group.map(row => {
    const moved = withDepth(row.style.kind === "heading" ? { ...row, style: plain } : row, delta);
    return !prose && moved.style.kind === "text" && !moved.style.depth ? { ...moved, style: topicStyle } : moved;
  });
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
  if (row.style.kind === "heading") {
    // 見出しの改行では、続きを通常の段落にする(アウトラインでは、トピックの下の項目にする)。
    // 行頭で押したときは、見出しを残して前に空の段落を入れる。
    const next = modeOf(state) === "outline" ? { ...plain, depth: 1 } : plain;
    if (from === 0 && row.text.length) before.style = plain;
    else following.style = next;
    return replaceRows(view, number, number + 1, [before, following], [from + 1, from + 1]);
  }
  if (row.style.number !== undefined) {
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
  // 空の見出しで改行すると、見出しをやめて通常の段落にする。
  if (!line.length && style.kind === "heading") return replaceRows(view, first, first + 1, [emptyRow()], [0, 0]);
  if (!line.length && style.kind === "text" && style.depth > 0) {
    const after = subtreeEnd(state, first);
    const rows = readRows(state, first, after).map(row => withDepth(row, -1));
    rows[0].style = { ...rows[0].style, number: undefined };
    // アウトラインで階層1の空の項目を抜けると、空行を挟んで新しいトピック(見出し1)を作る。
    // 文章モードでは、余分な空行を足さずに段落にする。
    const extra = style.depth === 1 && modeOf(state) === "outline";
    if (extra) rows.splice(1, 0, emptyRow(topicStyle));
    const caret = extra ? 1 : 0;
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
  // アウトラインのトピックの下には、項目の後ろに同じ段階の新しいトピックを作る。
  if (style.kind === "heading" && modeOf(state) === "outline") {
    const after = subtreeEnd(state, last);
    return replaceRows(view, after, after, [emptyRow(style)]);
  }
  // 文章モードの見出しは1行で完結するので、すぐ下に段落を入れる(続く見出しを飛ばさない)。
  if (style.kind === "heading") return replaceRows(view, last + 1, last + 1, [emptyRow()]);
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
    // 文章モードでは、空の通常行はその行だけを消す(後ろの行を字上げしたり、節をつなげたりしない)。
    if (!style.depth && modeOf(state) === "prose") {
      const caret = line.number === 1 || line.number === state.doc.lines ? 0 : -1;
      return replaceRows(view, line.number, line.number + 1, [], [caret, caret]);
    }
    const after = subtreeEnd(state, line.number);
    let root = line.number - 1;
    if (!style.depth) while (root > 1 && styleAt(state, root).depth) root--;
    const joinsSection = !style.depth && root > 1 && ["text", "heading"].includes(styleAt(state, root).kind);
    const rows = readRows(state, line.number + 1, after).map(row => joinsSection ? row : withDepth(row, -1));
    const caret = line.number === 1 || after > state.doc.lines && !rows.length ? 0 : -1;
    return replaceRows(view, line.number, after, rows, [caret, caret]);
  }
  // 文章モードでは、文字のある見出しの行頭で、見出しをやめて通常の段落にする。
  // アウトラインのトピックは、前の行につなげる。
  if (style.kind === "heading" && line.number > 1 && modeOf(state) === "prose") {
    return replaceRows(view, line.number, line.number + 1, [{ ...readRow(state, line.number), style: plain }], [0, 0]);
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

// number 行を含むコードブロックの最初の行と、最後の行の次の行。
export function codeBlockAt(state: EditorState, number: number): [number, number] | undefined {
  const { kind, depth } = styleAt(state, number);
  if (number === 1 || kind !== "code") return undefined;
  let first = number;
  while (first > 2) {
    const previous = styleAt(state, first - 1);
    if (previous.kind !== kind || previous.depth !== depth) break;
    first--;
  }
  return [first, blockEnd(state, first)];
}

// number 行を含むコードブロックの言語を変える。空文字なら言語なし。
export function setCodeLanguage(view: EditorView, number: number, lang: string) {
  const block = codeBlockAt(view.state, number);
  if (!block) return false;
  return restyleRows(view, block[0], block[1], ({ lang: _, ...style }) => lang ? { ...style, lang } : style);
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
      number: uniform && next !== "text" ? undefined : row.style.number,
      ...next === "code" && row.style.lang ? { lang: row.style.lang } : {} },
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

// 選択している本文の行(タイトルを除く)。
function bodyLines(state: EditorState): [number, number] | undefined {
  const [start, last] = lineSelection(state);
  const first = Math.max(start, 2);
  return first > last ? undefined : [first, last];
}

// 選択行の見出しの段階。すべて同じ段階の見出しならその段階、すべて階層0の通常行なら 0、それ以外は undefined。
export function activeHeading(state: EditorState) {
  const lines = bodyLines(state);
  if (!lines) return undefined;
  let found: number | undefined;
  for (let n = lines[0]; n <= lines[1]; n++) {
    const style = styleAt(state, n);
    const level = style.kind === "heading" ? style.level ?? 1 : style.kind === "text" && !style.depth ? 0 : undefined;
    if (level === undefined || (found !== undefined && found !== level)) return undefined;
    found = level;
  }
  return found;
}

// 選択行を段階 level の見出しにする。0 なら通常の段落に戻す。コードの行はそのまま残す。
export function setHeading(view: EditorView, level: number) {
  if (!single(view)) return !view.compositionStarted;
  const { state } = view;
  const lines = bodyLines(state);
  if (!lines) return true;
  const rows = readRows(state, lines[0], lines[1] + 1).map(row => row.style.kind === "code" ? row : ({
    ...row,
    style: level ? { kind: "heading", depth: 0, level } : plain,
  }));
  return replaceRows(view, lines[0], lines[1] + 1, rows, selectionOffsets(state, lines[0]));
}

// 見出しの切り替え。選択がすでにその段階の見出しなら通常の段落に戻す。
export function toggleHeading(view: EditorView, level: number) {
  return setHeading(view, activeHeading(view.state) === level ? 0 : level);
}

const isItem = (style: RowStyle, numbered: boolean) =>
  style.kind === "text" && style.depth > 0 && (style.number !== undefined) === numbered;

// 選択行がすべて(コードを除いて)箇条書きなら "bullet"、番号付きなら "numbered"。
export function activeList(state: EditorState) {
  const lines = bodyLines(state);
  if (!lines) return undefined;
  for (const numbered of [false, true]) {
    let any = false, all = true;
    for (let n = lines[0]; n <= lines[1]; n++) {
      const style = styleAt(state, n);
      if (style.kind === "code") continue;
      any = true;
      if (!isItem(style, numbered)) { all = false; break; }
    }
    if (any && all) return numbered ? "numbered" : "bullet";
  }
  return undefined;
}

// 選択行を箇条書き(numbered なら番号付き)にする。すでにそのリストなら、通常の段落に戻す。
// 階層0の行は階層1の項目にし、見出しは通常の項目にする。引用とコードはそのまま残す。
// 番号は、同じ階層の直前の番号付きの項目から続ける。
export function toggleList(view: EditorView, numbered: boolean) {
  if (!single(view)) return !view.compositionStarted;
  const { state } = view;
  const lines = bodyLines(state);
  if (!lines) return true;
  const [first, last] = lines;
  const rows = readRows(state, first, last + 1);
  const offsets = selectionOffsets(state, first);
  if (activeList(state) === (numbered ? "numbered" : "bullet")) {
    // 選択の中でいちばん浅い項目を階層0にし、深い項目は同じだけ字上げする。
    const shallowest = Math.min(...rows.filter(row => row.style.kind !== "code").map(row => row.style.depth));
    const lifted = rows.map(row => row.style.kind === "code" ? row : withDepth(row, -shallowest));
    return replaceRows(view, first, last + 1, lifted.map(row => row.style.depth || row.style.kind === "code" ? row : { ...row, style: plain }), offsets);
  }
  const counters = new Map<number, number>();
  const counterAt = (depth: number) => {
    if (!counters.has(depth)) {
      // 選択の直前にある同じ階層の番号付き項目から続ける。
      let n = first - 1, start = 1;
      while (n > 1) {
        const before = styleAt(state, n);
        if (before.depth < depth) break;
        if (before.depth === depth) { if (before.kind === "text" && before.number !== undefined) start = before.number + 1; break; }
        n--;
      }
      counters.set(depth, start);
    }
    const value = counters.get(depth)!;
    counters.set(depth, value + 1);
    return value;
  };
  const converted = rows.map(row => {
    const { kind } = row.style;
    if (kind === "code" || kind === "quote") return row;
    const depth = Math.max(1, row.style.depth);
    // 深い階層の番号は、浅い項目が来たら数え直す。
    for (const key of [...counters.keys()]) if (key > depth) counters.delete(key);
    return { ...row, style: { kind: "text", depth, number: numbered ? counterAt(depth) : undefined } };
  });
  return replaceRows(view, first, last + 1, converted, offsets);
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

/**
 * 見出しの節(見出しの行から、同じ段階以上の次の見出しの手前まで)を、見出し gap の前(headings の数なら末尾)へ移す。
 * sources が複数なら、選んだ節をまとめて(本文の順のまま)移す。ほかの選んだ節の中にある見出しは、その節と一緒に動く。
 * 文章モードでは、level を指定すると先頭の見出しがその段階になり、ほかの見出しも同じ幅だけ上下する。
 * headings は本文の先頭から順に並んだ見出しの行頭の位置と段階。動かすことがないときは false。
 */
export function moveSections(view: EditorView, headings: readonly { from: number; level: number }[], sources: readonly number[], gap: number, level?: number) {
  if (!single(view) || gap < 0 || gap > headings.length) return false;
  const { state } = view;
  const { doc } = state;
  const lineOf = (index: number) => (index >= headings.length ? doc.lines + 1 : doc.lineAt(headings[index]!.from).number);
  const roots: number[] = [];
  let reach = -1;
  for (const index of [...new Set(sources)].sort((a, b) => a - b)) {
    if (!headings[index] || index < reach) continue;
    roots.push(index);
    reach = index + 1;
    while (reach < headings.length && headings[reach]!.level > headings[index]!.level) reach++;
  }
  if (!roots.length) return false;
  const ranges = roots.map(root => {
    let next = root + 1;
    while (next < headings.length && headings[next]!.level > headings[root]!.level) next++;
    return [lineOf(root), lineOf(next)] as const;
  });
  const at = lineOf(gap);
  if (ranges.some(([first, end]) => at > first && at < end)) return false;
  const delta = modeOf(state) === "prose" && level ? level - headings[roots[0]!]!.level : 0;
  const lo = Math.min(ranges[0]![0], at), hi = Math.max(ranges[ranges.length - 1]![1], at);
  const inRange = (line: number) => ranges.some(([first, end]) => line >= first && line < end);
  const rowsInRange = readRows(state, lo, hi);
  const rowAt = (line: number) => rowsInRange[line - lo]!;
  const group = ranges.flatMap(([first, end]) => readRows(state, first, end)).map(row => {
    if (!delta || row.style.kind !== "heading") return row;
    return { ...row, style: { ...row.style, level: (row.style.level ?? 1) + delta } };
  });
  if (group.some(row => row.style.kind === "heading" && ((row.style.level ?? 1) < 1 || (row.style.level ?? 1) > 3))) return false;
  const out: Required<Row>[] = [];
  let offset = 0;
  for (let line = lo; line <= hi; line++) {
    if (line === at) { offset = rowLength(out); out.push(...group); }
    if (line < hi && !inRange(line)) out.push(rowAt(line));
  }
  // 並びも段階も変わらないなら何もしない。
  if (!delta) {
    const key = (row: Required<Row>) => JSON.stringify([row.text, row.style, row.spans]);
    const same = out.length === rowsInRange.length && out.every((row, i) => key(row) === key(rowsInRange[i]!));
    if (same) return false;
  }
  return replaceRows(view, lo, hi, out, [offset, offset]);
}

/** 見出し1つの節を動かす。moveSections の単数版。 */
export function moveSection(view: EditorView, headings: readonly { from: number; level: number }[], source: number, gap: number, level?: number) {
  return moveSections(view, headings, [source], gap, level);
}
