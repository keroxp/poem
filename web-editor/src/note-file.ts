import type { EditorState, RangeCursor, Text } from "@codemirror/state";
import { linkAddress } from "./inline.ts";
import type { InlineStyle, Mark, MarkValue, Row, RowKind, Span } from "./note.ts";
import { marks, note, plain } from "./note.ts";
import type { NoteFile, NoteNode, NoteRun } from "./types.ts";

const referenceEpoch = Date.UTC(2001, 0, 1);

// タイトルが空のメモを一覧に出すための、本文の最初の空でない行。先頭の数行だけを見る。
export function bodyPreview(doc: Text, limit = 20) {
  for (let number = 2; number <= Math.min(doc.lines, limit); number++) {
    const text = doc.line(number).text.trim();
    if (text) return text.slice(0, 60);
  }
  return "";
}

// 本文(2行目以降)に、空白以外の文字が1つもない。
export function bodyIsEmpty(doc: Text) {
  for (let number = 2; number <= doc.lines; number++) if (doc.line(number).text.trim()) return false;
  return true;
}

// 保存ファイルの本文に、空白以外の文字が1つもない。
export function fileBodyIsEmpty(file: NoteFile["note"]) {
  const stack = [...file.content.roots];
  while (stack.length) {
    const node = stack.pop()!;
    if ((node.runs ?? []).some(run => run.text.trim())) return false;
    stack.push(...(node.children ?? []));
  }
  return true;
}

export function decodeRows(file: NoteFile["note"]): Row[] {
  const rows: Row[] = [{ text: file.title.replace(/[\r\n]+/g, " ") }];
  const remaining: { nodes: Iterator<NoteNode>; depth: number }[] = [{ nodes: file.content.roots[Symbol.iterator](), depth: 0 }];
  while (remaining.length) {
    const parent = remaining.at(-1)!;
    const next = parent.nodes.next();
    if (next.done) {
      remaining.pop();
      continue;
    }
    const node = next.value;
    const depth = parent.depth + (node.extraIndent ?? 0);
    const kind: RowKind = node.kind ?? (node.code ? "code" : node.quote ? "quote" : "text");
    if (!["text", "quote", "code"].includes(kind) || !Number.isSafeInteger(depth) || depth < 0) {
      throw new Error("Invalid note line style");
    }
    const spans: Span[] = [];
    const row: Required<Row> = { text: "", style: { kind, depth, number: node.number }, spans };
    const spansByMark = new Map<Mark, Span>();
    const add = (mark: Mark, from: number, to: number, value: MarkValue) => {
      const last = spansByMark.get(mark);
      if (last?.to === from && last.value === value) {
        last.to = to;
      } else {
        const span: Span = { mark, from, to, value };
        spans.push(span);
        spansByMark.set(mark, span);
      }
    };
    for (const run of node.runs ?? []) {
      if (typeof run.text !== "string" || /[\r\n]/.test(run.text)) throw new Error("Invalid note run");
      const from = row.text.length;
      row.text += run.text;
      const to = row.text.length;
      if (from === to) continue;
      for (const mark of new Set(run.decorations ?? [])) {
        if ((marks as readonly string[]).includes(mark) && mark !== "link" && mark !== "ruby") add(mark as Mark, from, to, true);
      }
      if (typeof run.ruby === "string" && run.ruby) add("ruby", from, to, run.ruby);
      const link = typeof run.link === "string" ? linkAddress(run.link) : null;
      if (run.linkMode === "suppressed" || link && run.linkMode !== "automatic") {
        add("link", from, to, run.linkMode === "suppressed" ? false : link!.href);
      }
    }
    rows.push(row);
    remaining.push({ nodes: (node.children ?? [])[Symbol.iterator](), depth: depth + 1 });
  }
  if (rows.length === 1) rows.push({ text: "" });
  return rows;
}

function lineRuns(text: string, from: number, ranges: [Mark, RangeCursor<InlineStyle>][]): NoteRun[] {
  const to = from + text.length;
  const runs: NoteRun[] = [];
  for (let start = from; start < to;) {
    let end = to;
    const decorations: string[] = [];
    let link: MarkValue | undefined, ruby: MarkValue | undefined;
    for (const [mark, cursor] of ranges) {
      while (cursor.value && cursor.to <= start) cursor.next();
      if (!cursor.value) continue;
      if (cursor.from <= start) {
        end = Math.min(end, cursor.to);
        if (mark === "link") link = cursor.value.value;
        else if (mark === "ruby") ruby = cursor.value.value;
        else decorations.push(mark);
      } else end = Math.min(end, cursor.from);
    }
    const run: NoteRun = { text: text.slice(start - from, end - from), decorations };
    if (typeof ruby === "string" && ruby) run.ruby = ruby;
    if (link === false) run.linkMode = "suppressed";
    else if (typeof link === "string" && link) run.link = link;
    runs.push(run);
    start = end;
  }
  return runs;
}

export function encodeNote(state: EditorState, id: string, modified = Date.now()): NoteFile {
  const { rows, inline } = state.field(note);
  const rowStyle = rows.iter();
  const ranges = marks.map(mark => [mark, inline[mark].iter()] as [Mark, RangeCursor<InlineStyle>]);
  const lines = state.doc.iterLines();
  const title = lines.next().value as string;
  const roots: NoteNode[] = [];
  const parents: { depth: number; children: NoteNode[] }[] = [{ depth: -1, children: roots }];
  let from = title.length + 1;
  for (let line = lines.next(); !line.done; line = lines.next()) {
    while (rowStyle.value && rowStyle.from < from) rowStyle.next();
    const style = rowStyle.value && rowStyle.from === from ? rowStyle.value.style : plain;
    while (parents.at(-1)!.depth >= style.depth) parents.pop();
    const parent = parents.at(-1)!;
    const children: NoteNode[] = [];
    const node: NoteNode = { runs: lineRuns(line.value, from, ranges), children };
    if (style.kind !== "text") node.kind = style.kind;
    if (style.number !== undefined) node.number = style.number;
    const extraIndent = style.depth - parent.depth - 1;
    if (extraIndent) node.extraIndent = extraIndent;
    parent.children.push(node);
    parents.push({ depth: style.depth, children });
    from += line.value.length + 1;
  }
  return { version: 1, note: { id, title, content: { roots }, modified: (modified - referenceEpoch) / 1000 } };
}
