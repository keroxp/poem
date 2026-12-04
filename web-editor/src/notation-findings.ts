// 校正の指摘の位置と有効性を扱う。DOMや規則表に依存しないのでテストから直接使える。
import type { ChangeSet, EditorState } from "@codemirror/state";
import type { DecorationSet } from "@codemirror/view";
import { automaticLinks } from "./inline.ts";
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

/** 行の種類やインラインの装飾が変わったときに、もう校正の対象でない指摘を外す。 */
export function recheckFindings(set: DecorationSet, state: EditorState) {
  const lines = new Map<number, Span[] | null>();
  return set.update({
    filter: (from, to) => {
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
