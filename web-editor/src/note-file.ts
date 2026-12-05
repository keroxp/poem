import type { EditorState, Text } from "@codemirror/state";
import type { Row } from "./note.ts";
import { readRows } from "./note.ts";
import { parseNote, serializeNote } from "./note-format.ts";

const previewOf = (texts: Iterable<string>) => {
  for (const text of texts) {
    const trimmed = text.trim();
    if (trimmed) return trimmed.slice(0, 60);
  }
  return "";
};

// タイトルが空のメモを一覧に出すための、本文の最初の空でない行。先頭の数行だけを見る。
export function bodyPreview(doc: Text, limit = 20) {
  const lines: string[] = [];
  for (let number = 2; number <= Math.min(doc.lines, limit); number++) lines.push(doc.line(number).text);
  return previewOf(lines);
}

// タイトルにも本文にも、空白以外の文字が1つもない。
export function noteIsEmpty(doc: Text) {
  for (let number = 1; number <= doc.lines; number++) if (doc.line(number).text.trim()) return false;
  return true;
}

/** エディタの状態を、保存するファイルの文字列にする。ヘッダーと改行コードは保存処理が決める。 */
export function encodeNote(state: EditorState): string {
  const [title, ...rows] = readRows(state, 1, state.doc.lines + 1);
  return serializeNote({ header: [], title: title!.text, rows });
}

/** ファイルの文字列を、タイトルを1行目とした行の列にする。 */
export function decodeNote(text: string): Row[] {
  const { title, rows } = parseNote(text);
  return [{ text: title }, ...(rows.length ? rows : [{ text: "" }])];
}

// 保存ファイルのタイトルと本文に、空白以外の文字が1つもない。読めないファイルは空とみなさない。
export function textNoteIsEmpty(text: string) {
  try {
    const { title, rows } = parseNote(text);
    return !title.trim() && rows.every(row => !row.text.trim());
  }
  catch { return false; }
}

// 保存ファイルから、一覧に出すプレビューを作る。読めなければ空にする。
export function textPreview(text: string) {
  try { return previewOf(parseNote(text).rows.map(row => row.text)); }
  catch { return ""; }
}

/** 保存先が空のときに最初に作る、空のメモ。 */
export const blankNote = serializeNote({ header: [], title: "", rows: [] });
