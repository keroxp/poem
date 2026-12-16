// メモファイル形式(NOTE_FORMAT.md)の読み込みと書き出し。
// エディタの状態には依存せず、行(Row)の列とファイルの文字列を相互に変換する。
import { linkAddress } from "./inline.ts";
import type { Mark, MarkValue, NoteMode, Row, RowStyle, Span } from "./note.ts";
import { headingLevels, noteModes, topicStyle } from "./note.ts";

export type Header = [key: string, value: string][];
export interface NoteDocument {
  header: Header;
  title: string;
  /** 本文の行(エディタの2行目以降)。 */
  rows: Row[];
}
export interface ParsedNote extends NoteDocument {
  eol: "\n" | "\r\n";
  /** ヘッダーの `mode`。省略は outline(以前の形式。ルートの通常行を見出し1として読む)。 */
  mode: NoteMode;
}

const isMode = (value: string): value is NoteMode => (noteModes as readonly string[]).includes(value);
/** ヘッダーから文書の種類を読む。`mode` がなければ outline。 */
export const headerMode = (header: Header): NoteMode => {
  const value = header.find(([key]) => key === "mode")?.[1];
  return value !== undefined && isMode(value) ? value : "outline";
};
/** 保存するヘッダー。どちらのモードも書く(省略は以前の形式の印になる)。 */
export const modeHeader = (mode: NoteMode): Header => [["mode", mode]];

export class NoteFormatError extends Error {
  line: number;
  column: number;
  constructor(message: string, line: number, column = 1) {
    super(`${line}:${column}: ${message}`);
    this.name = "NoteFormatError";
    this.line = line;
    this.column = column;
  }
}

export const formatLine = "<!-- poem 1";
const headerEnd = "-->";
const keyPattern = /^[a-z][a-z0-9-]*$/;
// コードの囲みの開きに書く言語名(NOTE_FORMAT.md「コードブロック」)。
export const languagePattern = /^[A-Za-z0-9_+#.-]+$/;

type Toggle = "bold" | "italic" | "strike" | "underline" | "emphasis" | "code";
// 1つの位置で並ぶときの順番(NOTE_FORMAT.md「装飾の順番」)。
const toggles: readonly Toggle[] = ["code", "emphasis", "underline", "strike", "italic", "bold"];
const tokens: Record<Toggle, string> = { code: "`", emphasis: "==", underline: "++", strike: "~~", italic: "*", bold: "**" };

const isAsciiPunct = (c: string) => /^[!-\/:-@\[-`{-~]$/.test(c);
const isDigit = (c: string | undefined) => c !== undefined && c >= "0" && c <= "9";
const maxNumber = 999_999_999;

// ---------------------------------------------------------------- 書き出し

interface Unit { text: string; literal?: string }

function mergeSpans(spans: Span[], length: number) {
  const byMark = new Map<Mark, Span[]>();
  for (const span of spans) {
    const from = Math.max(0, span.from), to = Math.min(length, span.to);
    if (from >= to) continue;
    if (span.mark === "link" ? span.value !== false && typeof span.value !== "string" : !span.value) continue;
    if (span.mark === "ruby" && typeof span.value !== "string") continue;
    const list = byMark.get(span.mark) ?? [];
    list.push({ ...span, from, to });
    byMark.set(span.mark, list);
  }
  for (const [mark, list] of byMark) {
    list.sort((a, b) => a.from - b.from);
    const merged: Span[] = [];
    for (const span of list) {
      const last = merged.at(-1);
      const same = last && (mark === "ruby" || mark === "link" ? last.value === span.value : true);
      if (last && same && span.from <= last.to) last.to = Math.max(last.to, span.to);
      else merged.push({ ...span });
    }
    byMark.set(mark, merged);
  }
  return byMark;
}

interface Structure { kind: "ruby" | "link"; from: number; to: number; value: MarkValue }

// ルビとリンクを、入れ子に書ける形にする。交差するリンクはルビの境目で分ける。
function structures(byMark: Map<Mark, Span[]>): Structure[] {
  const rubies = byMark.get("ruby") ?? [];
  const result: Structure[] = rubies.map(span => ({ kind: "ruby", from: span.from, to: span.to, value: span.value }));
  for (const link of byMark.get("link") ?? []) {
    const cuts = new Set([link.from, link.to]);
    for (const ruby of rubies) {
      if (ruby.from > link.from && ruby.from < link.to) cuts.add(ruby.from);
      if (ruby.to > link.from && ruby.to < link.to) cuts.add(ruby.to);
    }
    const points = [...cuts].sort((a, b) => a - b);
    for (let i = 0; i + 1 < points.length; i++) result.push({ kind: "link", from: points[i]!, to: points[i + 1]!, value: link.value });
  }
  return result;
}

// 外側を先にする: 長いほう、同じならリンク。
const outerFirst = (a: Structure, b: Structure) => b.to - a.to || (a.kind === b.kind ? 0 : a.kind === "link" ? -1 : 1);

function escapeReading(text: string) {
  return text.replace(/[\\}]/g, c => "\\" + c);
}

function escapeUrl(url: string) {
  return url.replace(/[\\()]/g, c => "\\" + c);
}

function inlineUnits(row: Row): Unit[] {
  const { text } = row;
  if (/[\r\n]/.test(text)) throw new Error("Row text cannot contain line breaks");
  // 装飾のない行(大半)は、1文字ずつ集合を作らず逃がしだけを決める。
  if (!row.spans?.length) {
    const units: Unit[] = [];
    for (const char of text) units.push({ text: char, literal: "\\*`{[<".includes(char) ? "\\" + char : char });
    return units;
  }
  const byMark = mergeSpans(row.spans ?? [], text.length);
  const active = (position: number) => new Set(toggles.filter(mark =>
    (byMark.get(mark) ?? []).some(span => span.from <= position && position < span.to)));
  const opening = new Map<number, Structure[]>();
  for (const structure of structures(byMark)) {
    if (structure.kind === "ruby" && (typeof structure.value !== "string" || /[\r\n]/.test(structure.value))) throw new Error("Invalid ruby reading");
    if (structure.kind === "link" && structure.value !== false && (typeof structure.value !== "string" || !linkAddress(structure.value))) {
      throw new Error("Invalid link address");
    }
    const list = opening.get(structure.from) ?? [];
    list.push(structure);
    opening.set(structure.from, list);
  }
  const units: Unit[] = [];
  const stack: Structure[] = [];
  let previous = new Set<Toggle>();
  const chars = [...text];
  let position = 0;
  for (let index = 0; index <= chars.length; index++) {
    while (stack.length && stack.at(-1)!.to === position) {
      const done = stack.pop()!;
      units.push({ text: done.kind === "ruby" ? `|${escapeReading(done.value as string)}}` : `](${escapeUrl(done.value === false ? "" : done.value as string)})` });
    }
    const current = index < chars.length ? active(position) : new Set<Toggle>();
    for (const mark of toggles) if (previous.has(mark) && !current.has(mark)) units.push({ text: tokens[mark] });
    for (const mark of toggles) if (!previous.has(mark) && current.has(mark)) units.push({ text: tokens[mark] });
    previous = current;
    for (const structure of (opening.get(position) ?? []).sort(outerFirst)) {
      units.push({ text: structure.kind === "ruby" ? "{" : "[" });
      stack.push(structure);
    }
    if (index === chars.length) break;
    const char = chars[index]!;
    const inRuby = stack.some(item => item.kind === "ruby"), inLink = stack.some(item => item.kind === "link");
    const escape = "\\*`{[<".includes(char) || inRuby && char === "|" || inLink && char === "]";
    units.push({ text: char, literal: escape ? "\\" + char : char });
    position += char.length;
  }
  if (stack.length) throw new Error("Unclosed inline structure");
  return units;
}

// 逃がしを決めて文字列にする。最初の単位が本文の先頭(NOTE_FORMAT.md「正規形」)。
function renderUnits(units: Unit[]) {
  const out: string[] = [];
  for (let i = 0; i < units.length; i++) {
    const unit = units[i]!;
    if (unit.literal === undefined) { out.push(unit.text); continue; }
    let value = unit.literal;
    const char = unit.text;
    const next = units[i + 1];
    if (value === char) {
      if ("~+=".includes(char) && next?.text.startsWith(char)) value = "\\" + char;
      else if (char === "!" && next?.literal === undefined && next?.text === "[") value = "\\!";
      else if (i === 0 && "-+=_#> \t".includes(char)) value = "\\" + char;
    }
    out.push(value);
  }
  // 本文の先頭の数字の列 + "." か ")" + スペースか行末 は、番号付きリストに見えないよう記号を逃がす。
  let j = 0;
  while (j < units.length && units[j]!.literal !== undefined && isDigit(units[j]!.text)) j++;
  if (j > 0 && j < units.length && units[j]!.literal === units[j]!.text && ".)".includes(units[j]!.text)) {
    const after = units[j + 1];
    if (!after || after.literal === " ") out[j] = "\\" + units[j]!.text;
  }
  return out.join("");
}

// 逃がしが要らない行: 装飾がなく、記号・改行と先頭の空白・数字を含まない。
const plainLine = /^(?:[^\\*`{[<~+=!\d\-_#> \t\r\n][^\\*`{[<~+=!\r\n]*)?$/u;

export function serializeInline(row: Row) {
  if (!row.spans?.length && plainLine.test(row.text)) return row.text;
  return renderUnits(inlineUnits(row));
}

function checkNumber(number: number | undefined) {
  if (number === undefined) return undefined;
  if (!Number.isSafeInteger(number) || number < 0 || number > maxNumber) throw new Error("Invalid list number");
  return number;
}

/** ヘッダーとタイトル行を書き出す。 */
export function serializeHeader(header: Header, title: string): string[] {
  const lines = [formatLine];
  const seen = new Set<string>();
  for (const [key, value] of header) {
    if (!keyPattern.test(key) || seen.has(key) || /[\r\n]/.test(value) || value.includes(headerEnd)) {
      throw new Error("Invalid header field");
    }
    if (key === "mode" && !isMode(value)) throw new Error("Invalid note mode");
    seen.add(key);
    lines.push(value ? `${key}: ${value}` : `${key}:`);
  }
  lines.push(headerEnd);
  const cleanTitle = title.replace(/[\r\n]+/g, " ");
  lines.push(cleanTitle ? `# ${cleanTitle}` : "#");
  return lines;
}

/** 本文の行の列をファイル行の配列へ書き出す。コードブロックは途中で切らずに渡す。 */
export function serializeRows(rows: readonly Row[]): string[] {
  const lines: string[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    const style: RowStyle = row.style ?? { kind: "text", depth: 0 };
    const depth = style.depth;
    if (!Number.isSafeInteger(depth) || depth < 0) throw new Error("Invalid row depth");
    if (style.kind === "code") {
      const block = [row.text];
      while (i + 1 < rows.length && rows[i + 1]!.style?.kind === "code" && rows[i + 1]!.style!.depth === depth) block.push(rows[++i]!.text);
      if (block.some(text => /[\r\n]/.test(text))) throw new Error("Row text cannot contain line breaks");
      let longest = 0;
      for (const text of block) {
        const matches = text.match(/`+/g);
        if (matches) for (const run of matches) if (run.length > longest) longest = run.length;
      }
      const fence = "`".repeat(Math.max(3, longest + 1));
      const indent = " ".repeat(4 * depth);
      const lang = style.lang ?? "";
      if (lang && !languagePattern.test(lang)) throw new Error("Invalid code language");
      lines.push(indent + fence + lang, ...block.map(text => text ? indent + text : ""), indent + fence);
      continue;
    }
    if (style.kind === "heading") {
      if (depth !== 0 || !headingLevels.includes(style.level as 1)) throw new Error("Invalid heading");
      const content = serializeInline(row);
      lines.push("#".repeat(style.level! + 1) + (content ? " " + content : ""));
      continue;
    }
    if (style.kind !== "text" && style.kind !== "quote") throw new Error("Invalid row kind");
    const content = serializeInline(row);
    const body = style.kind === "quote" ? (content ? `> ${content}` : ">") : content;
    if (depth === 0) {
      lines.push(body);
    } else {
      const number = checkNumber(style.number);
      const marker = number === undefined ? "-" : `${number}.`;
      lines.push(" ".repeat(4 * (depth - 1)) + marker + (body ? " " + body : ""));
    }
  }
  return lines;
}

export function serializeNote({ header, title, rows }: NoteDocument, eol: "\n" | "\r\n" = "\n") {
  return [...serializeHeader(header, title), ...serializeRows(rows)].join(eol) + eol;
}

// ---------------------------------------------------------------- 読み込み

function splitLines(text: string): { lines: string[]; eol: "\n" | "\r\n" } {
  const first = text.indexOf("\n");
  if (first < 0) throw new NoteFormatError("Missing line break", 1, text.length + 1);
  const eol = first > 0 && text[first - 1] === "\r" ? "\r\n" : "\n";
  const lines = text.split(eol);
  if (lines.at(-1) !== "") throw new NoteFormatError("The last line must end with a line break", lines.length, lines.at(-1)!.length + 1);
  lines.pop();
  lines.forEach((line, index) => {
    const bad = eol === "\n" ? line.indexOf("\r") : line.search(/[\r\n]/);
    if (bad >= 0) throw new NoteFormatError("Mixed or stray line break", index + 1, bad + 1);
  });
  return { lines, eol };
}

/** ヘッダーとタイトルを読む。本文の最初の行の番号(0始まり)も返す。 */
export function parseHead(lines: string[]) {
  const first = lines[0] ?? "";
  if (first !== formatLine) {
    throw new NoteFormatError(first.startsWith("<!-- poem ") ? "Unsupported format version" : "Not a Poem note file", 1);
  }
  const header: Header = [];
  const keys = new Set<string>();
  let index = 1;
  for (; index < lines.length && lines[index] !== headerEnd; index++) {
    const line = lines[index]!;
    const colon = line.indexOf(":");
    const key = colon < 0 ? "" : line.slice(0, colon);
    if (!keyPattern.test(key)) throw new NoteFormatError("Invalid header key", index + 1);
    const rest = line.slice(colon + 1);
    if (rest && (!rest.startsWith(" ") || rest.length === 1)) throw new NoteFormatError("Invalid header value", index + 1, colon + 2);
    const value = rest.slice(1);
    if (value.includes(headerEnd)) throw new NoteFormatError("Header value cannot contain -->", index + 1, colon + 3);
    if (keys.has(key)) throw new NoteFormatError("Duplicate header key", index + 1);
    if (key === "mode" && !isMode(value)) throw new NoteFormatError("Invalid mode", index + 1, colon + 3);
    keys.add(key);
    header.push([key, value]);
  }
  if (index >= lines.length) throw new NoteFormatError("Unclosed header", lines.length + 1);
  const titleLine = lines[index + 1];
  if (titleLine === undefined || !(titleLine === "#" || titleLine.startsWith("# "))) throw new NoteFormatError("Missing title line", index + 2);
  return { header, title: titleLine.slice(2), body: index + 2 };
}

class InlineParser {
  private text = "";
  private spans: Span[] = [];
  private open = new Map<Toggle, number>();
  private stack: { kind: "ruby" | "link"; from: number; column: number }[] = [];
  private i: number;
  private line: string;
  private lineNo: number;

  constructor(line: string, start: number, lineNo: number) {
    this.line = line;
    this.i = start;
    this.lineNo = lineNo;
  }

  private fail(message: string, at = this.i): never {
    throw new NoteFormatError(message, this.lineNo, at + 1);
  }

  private toggle(mark: Toggle) {
    const from = this.open.get(mark);
    if (from === undefined) { this.open.set(mark, this.text.length); return; }
    if (from === this.text.length) this.fail("Empty formatting");
    this.spans.push({ mark, from, to: this.text.length, value: true });
    this.open.delete(mark);
  }

  private escape(atStart: boolean) {
    const next = this.line[this.i + 1];
    if (next === undefined) this.fail("Backslash at the end of the line");
    if (!isAsciiPunct(next) && !(atStart && (next === " " || next === "\t"))) this.fail("Invalid escape");
    this.i += 2;
    return next;
  }

  // 逃がしだけを読む部分(よみ、URL)。stop のどれかで止まる。
  private raw(stop: string, forbidden: RegExp | undefined, what: string) {
    let value = "";
    for (;;) {
      const c = this.line[this.i];
      if (c === undefined) this.fail(`Unclosed ${what}`);
      if (c === "\\") { value += this.escape(false); continue; }
      if (stop.includes(c)) return value;
      if (forbidden?.test(c)) this.fail(`Invalid character in ${what}`);
      value += c;
      this.i++;
    }
  }

  private add(span: Span) {
    // 隣り合っていて値が同じルビとリンクは1つにまとめる。
    const last = this.spans.findLast(item => item.mark === span.mark);
    if (last && last.to === span.from && last.value === span.value) last.to = span.to;
    else this.spans.push(span);
  }

  parse(): { text: string; spans: Span[] } {
    const { line } = this;
    const start = this.i;
    while (this.i < line.length) {
      const c = line[this.i]!;
      const next = line[this.i + 1];
      const top = this.stack.at(-1);
      switch (c) {
        case "\\": this.text += this.escape(this.i === start); continue;
        case "*":
          if (next === "*") { this.toggle("bold"); this.i += 2; } else { this.toggle("italic"); this.i++; }
          continue;
        case "~": case "+": case "=":
          if (next === c) { this.toggle(c === "~" ? "strike" : c === "+" ? "underline" : "emphasis"); this.i += 2; continue; }
          break;
        case "`": this.toggle("code"); this.i++; continue;
        case "{":
          if (this.stack.some(item => item.kind === "ruby")) this.fail("Nested ruby");
          this.stack.push({ kind: "ruby", from: this.text.length, column: this.i });
          this.i++;
          continue;
        case "[":
          if (this.stack.some(item => item.kind === "link")) this.fail("Nested link");
          this.stack.push({ kind: "link", from: this.text.length, column: this.i });
          this.i++;
          continue;
        case "|":
          if (top?.kind === "ruby") {
            if (top.from === this.text.length) this.fail("Empty ruby base");
            this.i++;
            const reading = this.raw("}", undefined, "ruby");
            if (!reading) this.fail("Empty ruby reading");
            this.i++;
            this.stack.pop();
            this.add({ mark: "ruby", from: top.from, to: this.text.length, value: reading });
            continue;
          }
          if (this.stack.some(item => item.kind === "ruby")) this.fail("Unescaped | inside a link in ruby");
          break;
        case "]":
          if (top?.kind === "link") {
            if (top.from === this.text.length) this.fail("Empty link text");
            if (next !== "(") this.fail("Expected ( after ]", this.i + 1);
            const at = this.i + 2;
            this.i += 2;
            const url = this.raw(")", /[()\s]/u, "link address");
            this.i++;
            let value: MarkValue = false;
            if (url) {
              const address = linkAddress(url);
              if (!address) this.fail("Invalid link address", at);
              value = address.href;
            }
            this.stack.pop();
            this.add({ mark: "link", from: top.from, to: this.text.length, value });
            continue;
          }
          if (this.stack.some(item => item.kind === "link")) this.fail("Unescaped ] inside ruby in a link");
          break;
      }
      this.text += c;
      this.i++;
    }
    if (this.stack.length) this.fail(this.stack.at(-1)!.kind === "ruby" ? "Unclosed ruby" : "Unclosed link", this.stack.at(-1)!.column);
    if (this.open.size) this.fail("Unclosed formatting");
    this.spans.sort((a, b) => a.from - b.from || a.to - b.to);
    return { text: this.text, spans: this.spans };
  }
}

export function parseInline(line: string, start: number, lineNo: number) {
  return new InlineParser(line, start, lineNo).parse();
}

function textRow(line: string, start: number, lineNo: number, style: RowStyle): Row {
  const { text, spans } = parseInline(line, start, lineNo);
  const row: Row = { text, style };
  if (spans.length) row.spans = spans;
  return row;
}

// 項目の記号の後(スペースか行末)から読む。
function itemBody(line: string, at: number, lineNo: number, depth: number, number: number | undefined): Row {
  const style = (kind: "text" | "quote"): RowStyle => number === undefined ? { kind, depth } : { kind, depth, number };
  if (at === line.length) return { text: "", style: style("text") };
  if (line[at] !== " ") throw new NoteFormatError("Expected a space after the list marker", lineNo, at + 1);
  if (at + 1 === line.length) throw new NoteFormatError("Trailing space after the list marker", lineNo, at + 2);
  if (line[at + 1] === ">") {
    if (at + 2 === line.length) return { text: "", style: style("quote") };
    if (line[at + 2] !== " " || at + 3 === line.length) throw new NoteFormatError("Expected a space after >", lineNo, at + 3);
    return textRow(line, at + 3, lineNo, style("quote"));
  }
  return textRow(line, at + 1, lineNo, style("text"));
}

function marker(line: string, at: number) {
  if (line[at] === "-") return { end: at + 1, number: undefined };
  let end = at;
  while (isDigit(line[end])) end++;
  if (end === at || line[end] !== ".") return undefined;
  const digits = line.slice(at, end);
  return { end: end + 1, number: digits, after: line[end + 1] };
}

export function parseNote(source: string): ParsedNote {
  const { lines, eol } = splitLines(source);
  const { header, title, body } = parseHead(lines);
  const rows: Row[] = [];
  for (let index = body; index < lines.length; index++) {
    const line = lines[index]!;
    const lineNo = index + 1;
    if (line === "") { rows.push({ text: "", style: { kind: "text", depth: 0 } }); continue; }
    let spaces = 0;
    while (line[spaces] === " ") spaces++;
    const c = line[spaces];
    // コードブロック
    if (c === "`" && (spaces > 0 || line[1] === "`")) {
      if (spaces % 4) throw new NoteFormatError("Indentation must be a multiple of 4 spaces", lineNo, spaces + 1);
      const depth = spaces / 4;
      let n = 0;
      while (line[spaces + n] === "`") n++;
      if (n < 3) throw new NoteFormatError("A code fence needs at least 3 backticks", lineNo, spaces + 1);
      const lang = line.slice(spaces + n);
      if (lang && !languagePattern.test(lang)) throw new NoteFormatError("Invalid code language", lineNo, spaces + n + 1);
      const indent = line.slice(0, spaces), close = indent + "`".repeat(n);
      const start = rows.length;
      for (index++; ; index++) {
        if (index >= lines.length) throw new NoteFormatError("Unclosed code block", lineNo);
        const content = lines[index]!;
        if (content === close) break;
        if (content && !content.startsWith(indent)) throw new NoteFormatError("Code line is not indented enough", index + 1);
        rows.push({ text: content.slice(indent.length), style: lang ? { kind: "code", depth, lang } : { kind: "code", depth } });
      }
      if (rows.length === start) throw new NoteFormatError("Empty code block", lineNo);
      continue;
    }
    if (spaces > 0) {
      if (spaces % 4) throw new NoteFormatError("Indentation must be a multiple of 4 spaces", lineNo, spaces + 1);
      const found = marker(line, spaces);
      if (!found) throw new NoteFormatError("Expected a list marker", lineNo, spaces + 1);
      rows.push(itemRow(line, found, spaces, lineNo, spaces / 4 + 1));
      continue;
    }
    if (c === "-" && (line.length === 1 || line[1] === " ")) {
      rows.push(itemRow(line, marker(line, 0)!, 0, lineNo, 1));
      continue;
    }
    if (isDigit(c)) {
      const found = marker(line, 0);
      if (found && (found.after === undefined || found.after === " ")) {
        rows.push(itemRow(line, found, 0, lineNo, 1));
        continue;
      }
    }
    if (c === ">") {
      if (line.length === 1) { rows.push({ text: "", style: { kind: "quote", depth: 0 } }); continue; }
      if (line[1] !== " " || line.length === 2) throw new NoteFormatError("Expected a space after >", lineNo, 2);
      rows.push(textRow(line, 2, lineNo, { kind: "quote", depth: 0 }));
      continue;
    }
    // 見出し: "##"〜"####" の後にスペースか行末。それ以外の "#" で始まる行は地の文として読む。
    if (c === "#") {
      let n = 0;
      while (line[n] === "#") n++;
      const level = n - 1;
      if (headingLevels.includes(level as 1) && (n === line.length || line[n] === " ")) {
        if (n === line.length) { rows.push({ text: "", style: { kind: "heading", depth: 0, level } }); continue; }
        if (n + 1 === line.length) throw new NoteFormatError("Trailing space after the heading marker", lineNo, n + 2);
        rows.push(textRow(line, n + 1, lineNo, { kind: "heading", depth: 0, level }));
        continue;
      }
    }
    rows.push(textRow(line, 0, lineNo, { kind: "text", depth: 0 }));
  }
  // mode のないファイルは以前のアウトライン。トピックだったルートの通常行(空行を除く)を見出し1として読む。
  const legacy = !header.some(([key]) => key === "mode");
  const read = legacy ? rows.map(row => row.style?.kind === "text" && !row.style.depth && row.text ? { ...row, style: topicStyle } : row) : rows;
  return { header, title, rows: read, eol, mode: headerMode(header) };
}

function itemRow(line: string, found: { end: number; number: string | undefined }, at: number, lineNo: number, depth: number) {
  let number: number | undefined;
  if (found.number !== undefined) {
    if (found.number.length > 9 || found.number.length > 1 && found.number.startsWith("0")) {
      throw new NoteFormatError("Invalid list number", lineNo, at + 1);
    }
    number = Number(found.number);
  }
  return itemBody(line, found.end, lineNo, depth, number);
}
