import type { EditorView } from "@codemirror/view";
import type { EditorState } from "@codemirror/state";
import type { Row, Span } from "./note.ts";
import { readRow, replaceRows, sliceRow } from "./note.ts";

const kanji = "\\u3400-\\u9fff\\uf900-\\ufaff々〆ヶ";
const notation = new RegExp(
  `《《([^《》]+)》》|｜([^《》｜]+)《([^《》]+)》|([${kanji}]+)《([^《》]+)》`, "gu");

// アプリ内でコピーした直近の断片。クリップボードの文字列が一致するときだけ、スタイル付きで貼り付ける。
let copied: { text: string; rows: Row[] } | undefined;

export function rememberCopy(state: EditorState, from: number, to: number, text: string) {
  const { doc } = state;
  const rows: Row[] = [];
  for (let n = doc.lineAt(from).number; n <= doc.lineAt(to).number; n++) {
    const line = doc.line(n);
    rows.push(sliceRow(readRow(state, n), Math.max(from, line.from) - line.from, Math.min(to, line.to) - line.from));
  }
  copied = { text, rows };
}

export function forgetCopy() {
  copied = undefined;
}

// 親文字《よみ》、｜親文字《よみ》、《《傍点》》 を、ルビと傍点の付いた行に戻す。
export function parseNotation(text: string): Row[] {
  return text.split(/\r\n|\r|\n/).map(line => {
    let out = "", at = 0;
    const spans: Span[] = [];
    for (const match of line.matchAll(notation)) {
      out += line.slice(at, match.index);
      at = match.index + match[0].length;
      const [, dots, explicit, explicitReading, implicit, implicitReading] = match;
      const base = (dots ?? explicit ?? implicit)!;
      spans.push(dots !== undefined
        ? { mark: "emphasis", from: out.length, to: out.length + base.length, value: true }
        : { mark: "ruby", from: out.length, to: out.length + base.length, value: (explicitReading ?? implicitReading)! });
      out += base;
    }
    return { text: out + line.slice(at), spans };
  });
}

function join(a: Row, b: Row): Row {
  const offset = a.text.length;
  return {
    text: a.text + b.text,
    style: a.style,
    spans: [...(a.spans ?? []), ...(b.spans ?? []).map(span => ({ ...span, from: span.from + offset, to: span.to + offset }))],
  };
}

// 選択範囲を rows に置き換える。最初の行は選択の前の文字につなぎ、最後の行は選択の後ろの文字につなぐ。
// 2行目以降は、貼り付け先の階層に合わせて字下げ量をずらし、種類(引用・コード)や番号は保つ。
export function insertRows(view: EditorView, rows: Row[]) {
  if (view.compositionStarted || !rows.length) return false;
  const { state } = view;
  const { doc, selection } = state;
  if (selection.ranges.length !== 1) return false;
  const { from, to } = selection.main;
  const startLine = doc.lineAt(from), endLine = doc.lineAt(to);
  if (startLine.number === 1) return false;
  const prefix = sliceRow(readRow(state, startLine.number), 0, from - startLine.from);
  const suffix = sliceRow(readRow(state, endLine.number), to - endLine.from);
  const shift = prefix.style.depth - (rows[0]!.style?.depth ?? prefix.style.depth);
  const lines: Row[] = rows.map((row, index) => index === 0 ? row : {
    ...row,
    style: row.style ? { ...row.style, depth: Math.max(0, row.style.depth + shift) } : prefix.style,
  });
  const out = [join(prefix, lines[0]!), ...lines.slice(1)];
  const last = out.length - 1;
  let caret = out[last]!.text.length;
  for (let i = 0; i < last; i++) caret += out[i]!.text.length + 1;
  out[last] = join(out[last]!, suffix);
  return replaceRows(view, startLine.number, endLine.number + 1, out, [caret, caret]);
}

// ペーストイベントの処理。リッチな貼り付けを行ったら true。
export function pasteRich(event: ClipboardEvent, view: EditorView) {
  const text = event.clipboardData?.getData("text/plain");
  if (!text) return false;
  let rows: Row[];
  if (copied?.text === text) rows = structuredClone(copied.rows);
  else if (text.includes("《")) rows = parseNotation(text);
  else return false;
  if (!insertRows(view, rows)) return false;
  event.preventDefault();
  return true;
}
