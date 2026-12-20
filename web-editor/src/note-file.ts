import type { EditorState, Text } from "@codemirror/state";
import type { NoteMode, Row } from "./note.ts";
import { modeOf, readRows, styleAt } from "./note.ts";
import { modeHeader, parseNote, serializeHeader, serializeNote, serializeRows } from "./note-format.ts";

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

/** 新しいメモが最初に持つ仮のタイトル。デスクトップ版の保存処理(notes.cjs)と揃える。 */
export const untitledTitle = "無題のメモ";
const blankTitle = (title: string) => !title.trim() || title.trim() === untitledTitle;

// 本文に空白以外の文字が1つもなく、タイトルも空か仮のタイトルのまま。
export function noteIsEmpty(doc: Text) {
  if (!blankTitle(doc.line(1).text)) return false;
  for (let number = 2; number <= doc.lines; number++) if (doc.line(number).text.trim()) return false;
  return true;
}

/** エディタの状態を、保存するファイルの文字列にする。ヘッダーと改行コードは保存処理が決める。 */
export function encodeNote(state: EditorState): string {
  const [title, ...rows] = readRows(state, 1, state.doc.lines + 1);
  return serializeNote({ header: modeHeader(modeOf(state)), title: title!.text, rows });
}

export interface EncodeNoteAsyncOptions {
  /** 1回の処理でまとめる行数の目安。 */
  chunkLines?: number;
  /** true を返すと中断して undefined を返す。 */
  shouldAbort?: () => boolean;
  /** false を返すと以降の譲りを省いて最後まで一気に処理する。 */
  shouldYield?: () => boolean;
  /** メインスレッドへ制御を譲る関数。 */
  yieldToMain?: () => Promise<void>;
}

const nextTick = () => new Promise<void>(resolve => setTimeout(resolve, 0));

/**
 * エディタの状態を、メインスレッドを長く止めないようチャンクごとに分けて保存ファイルの文字列にする。
 * 途中で中断されたときは undefined を返す。結果は encodeNote(state) と一致する。
 */
export async function encodeNoteAsync(state: EditorState, options: EncodeNoteAsyncOptions = {}): Promise<string | undefined> {
  const { chunkLines = 1500, shouldAbort, shouldYield, yieldToMain = nextTick } = options;
  const { doc } = state;
  const parts = [serializeHeader(modeHeader(modeOf(state)), doc.line(1).text).join("\n")];
  let line = 2;
  while (line <= doc.lines) {
    if (shouldAbort?.()) return undefined;
    let end = Math.min(doc.lines, line + chunkLines - 1);
    // コードブロックの途中で切るとフェンスが割れるため、ブロックの末尾まで進める。
    while (end < doc.lines && styleAt(state, end + 1).kind === "code") end++;
    parts.push(serializeRows(readRows(state, line, end + 1)).join("\n"));
    line = end + 1;
    if (line <= doc.lines && shouldYield?.() !== false) await yieldToMain();
  }
  if (shouldAbort?.()) return undefined;
  return parts.join("\n") + "\n";
}

/** ファイルの文字列を、タイトルを1行目とした行の列と、文書の種類にする。 */
export function decodeNoteFile(text: string): { rows: Row[]; mode: NoteMode } {
  const { title, rows, mode } = parseNote(text);
  return { rows: [{ text: title }, ...(rows.length ? rows : [{ text: "" }])], mode };
}

/** ファイルの文字列を、タイトルを1行目とした行の列にする。 */
export const decodeNote = (text: string): Row[] => decodeNoteFile(text).rows;

// 保存ファイルの本文に空白以外の文字がなく、タイトルも空か仮のタイトルのまま。読めないファイルは空とみなさない。
export function textNoteIsEmpty(text: string) {
  try {
    const { title, rows } = parseNote(text);
    return blankTitle(title) && rows.every(row => !row.text.trim());
  }
  catch { return false; }
}

// 保存ファイルから、一覧に出すプレビューを作る。読めなければ空にする。
export function textPreview(text: string) {
  try { return previewOf(parseNote(text).rows.map(row => row.text)); }
  catch { return ""; }
}

/** 保存先が空のときに最初に作る、空のメモ。新しいメモと同じく文章モードで始める。 */
export const blankNote = serializeNote({ header: modeHeader("prose"), title: "", rows: [] });
