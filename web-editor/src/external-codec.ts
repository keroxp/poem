import type { EditorState } from "@codemirror/state";
import { parseMarkdownToNote, serializeStateToMarkdown, type MarkdownMeta } from "./markdown-codec.ts";
import { modeOf, readRows, type NoteMode, type Row } from "./note.ts";
import { parseNote, serializeNote, type Header } from "./note-format.ts";

export type ExternalFormat =
  | { kind: "markdown"; meta: MarkdownMeta }
  | { kind: "poem"; header: Header; eol: "\n" | "\r\n" };

export function isExternalFileName(name: string) {
  return /\.(?:poem|md|markdown)$/i.test(name);
}

export function parseExternal(name: string, text: string): { rows: Row[]; mode: NoteMode; format: ExternalFormat } {
  if (!isExternalFileName(name)) throw new Error("Unsupported file format");
  if (/\.poem$/i.test(name)) {
    const { title, rows, mode, header, eol } = parseNote(text);
    return {
      rows: [{ text: title }, ...rows],
      mode, format: { kind: "poem", header, eol },
    };
  }
  const { rows, meta } = parseMarkdownToNote(text);
  return { rows, mode: "prose", format: { kind: "markdown", meta } };
}

export function serializeExternal(state: EditorState, format: ExternalFormat): string {
  if (format.kind === "markdown") return serializeStateToMarkdown(state, format.meta);
  // 外部ファイルはライブラリの保存処理を通らないので、IDや独自ヘッダーもここで保持する。
  const header: Header = format.header.map(([key, value]) => [key, key === "mode" ? modeOf(state) : value]);
  if (!header.some(([key]) => key === "mode")) header.push(["mode", modeOf(state)]);
  const [title, ...rows] = readRows(state, 1, state.doc.lines + 1);
  return serializeNote({ header, title: title!.text, rows }, format.eol);
}
