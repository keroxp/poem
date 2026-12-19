// 校正の指摘の位置と有効性を扱う。DOMや規則表に依存しないのでテストから直接使える。
import type { ChangeSet, EditorState, Text } from "@codemirror/state";
import { RangeSet } from "@codemirror/state";
import type { DecorationSet } from "@codemirror/view";
import { Decoration } from "@codemirror/view";
import { automaticLinks } from "./inline.ts";
import type { NoteData } from "./note.ts";
import { lineStyle, note } from "./note.ts";

export interface Rule { actual: string; replacement: string }
export interface Finding extends Rule { from: number; to: number }
interface Span { from: number; to: number }

/** 本文の行だけを校正する。トピックや引用などの行は対象外。 */
export function checkableLine(state: EditorState, line: { from: number }) {
  return lineStyle(state.field(note).rows, line.from).kind === "text";
}

export function urlsIn(state: EditorState, line: { from: number; text: string }): Span[] {
  return [...automaticLinks(state, line)];
}

/** コード・リンク・ルビ・URLにかかる語は校正しない。 */
export function checkable(state: EditorState, urls: Span[], from: number, to: number) {
  if (urls.some(url => url.from < to && url.to > from)) return false;
  const { inline } = state.field(note);
  for (const name of ["code", "link", "ruby"] as const) {
    let hit = false;
    inline[name].between(from, to, (start, end) => {
      if (start < to && end > from) hit = true;
      return hit ? false : undefined;
    });
    if (hit) return false;
  }
  return true;
}

/**
 * 再検査が終わるまで、表示中の指摘を編集に追従させる。
 * 編集された範囲にかかる指摘は古くなっている可能性が高いので外す。
 */
export function followFindings(set: DecorationSet, changes: ChangeSet) {
  const edited: [number, number][] = [];
  changes.iterChangedRanges((_fromA, _toA, fromB, toB) => edited.push([fromB, toB]));
  return set.map(changes).update({
    filter: (from, to) => !edited.some(([start, end]) => from < end && to > start),
  });
}

export type LineSpan = [from: number, to: number];

/** ソート済みで重ならない範囲のどれかに、[from, to] がかかるか。二分探索で調べる。 */
export function inSpans(spans: LineSpan[], from: number, to: number) {
  let low = 0, high = spans.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (spans[mid]![1] < from) low = mid + 1;
    else high = mid;
  }
  return low < spans.length && spans[low]![0] <= to;
}

/** 検査し直す範囲と、検査せずに引き継ぐ指摘。baseline がなければ文書全体を検査する。 */
export function scanPlan(doc: Text, baseline: DecorationSet | undefined, changes: ChangeSet | undefined, dirty: LineSpan[]) {
  const first = doc.line(1).to + 1;
  if (!baseline) return { spans: first < doc.length ? [[first, doc.length] as LineSpan] : [], retained: Decoration.none as DecorationSet };
  const spans = dirty.map(([from, to]): LineSpan => [Math.max(from, first), to]).filter(([from, to]) => from < to);
  const mapped = changes && !changes.empty ? baseline.map(changes) : baseline;
  const retained = dirty.length
    ? mapped.update({
      filterFrom: dirty[0]![0],
      filterTo: dirty[dirty.length - 1]![1],
      filter: (start, end) => !inSpans(dirty, start, end),
    })
    : mapped;
  return { spans, retained };
}

/** 範囲を行の端まで広げ、重なる・隣り合うものをまとめる。 */
export function lineSpans(doc: Text, ranges: LineSpan[]): LineSpan[] {
  const spans = ranges.map(([from, to]): LineSpan => [doc.lineAt(Math.min(from, doc.length)).from, doc.lineAt(Math.min(to, doc.length)).to])
    .sort((a, b) => a[0] - b[0]);
  const merged: LineSpan[] = [];
  for (const span of spans) {
    const last = merged[merged.length - 1];
    if (last && span[0] <= last[1] + 1) last[1] = Math.max(last[1], span[1]);
    else merged.push([span[0], span[1]]);
  }
  return merged;
}

/**
 * 校正の対象かどうかが変わりうる範囲(新しい文書の位置)。
 * 行の種類が本文かどうかと、コード・リンク・ルビの装飾を前後で比べる。
 */
export function restyledRanges(before: NoteData, after: NoteData, changes: ChangeSet): LineSpan[] {
  const found: LineSpan[] = [];
  const isText = (value: { style: { kind: string } } | null) => !value || value.style.kind === "text";
  RangeSet.compare([before.rows], [after.rows], changes, {
    compareRange() {},
    comparePoint(from, to, a, b) { if (isText(a) !== isText(b)) found.push([from, to]); },
  });
  for (const name of ["code", "link", "ruby"] as const) {
    if (before.inline[name] === after.inline[name]) continue;
    RangeSet.compare([before.inline[name]], [after.inline[name]], changes, {
      compareRange(from, to) { found.push([from, to]); },
      comparePoint(from, to) { found.push([from, to]); },
    });
  }
  return found;
}

/** 行の種類やインラインの装飾が変わったときに、もう校正の対象でない指摘を外す。変わった範囲だけを調べる。 */
export function recheckFindings(set: DecorationSet, state: EditorState, spans?: LineSpan[]) {
  if (spans && !spans.length) return set;
  const lines = new Map<number, Span[] | null>();
  return set.update({
    ...(spans ? { filterFrom: spans[0]![0], filterTo: spans[spans.length - 1]![1] } : {}),
    filter: (from, to) => {
      // 変わった範囲の外にある指摘は、そのまま残す。
      if (spans && !inSpans(spans, from, to)) return true;
      const line = state.doc.lineAt(from);
      let urls = lines.get(line.number);
      if (urls === undefined) {
        urls = checkableLine(state, line) ? urlsIn(state, line) : null;
        lines.set(line.number, urls);
      }
      return urls !== null && checkable(state, urls, from, to);
    },
  });
}

/** 一覧の項目は一覧を作った時点の位置を持つので、その後の編集に合わせてずらす。 */
export function listedFinding(finding: Finding, changes: ChangeSet | undefined): Finding {
  if (!changes) return finding;
  return { ...finding, from: changes.mapPos(finding.from, 1), to: changes.mapPos(finding.to, -1) };
}

/** 現在の位置の指摘が、いま表示している指摘と一致するか。 */
export function isShown(set: DecorationSet, finding: Finding) {
  let shown = false;
  set.between(finding.from, finding.to, (start, end, mark) => {
    if (start === finding.from && end === finding.to && mark.spec.rule.actual === finding.actual) shown = true;
  });
  return shown;
}
