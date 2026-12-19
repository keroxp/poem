import type { EditorView } from "@codemirror/view";
import type { EditorState } from "@codemirror/state";
import type { Row, Span } from "./note.ts";
import { marks, readRow, replaceRows, sliceRow } from "./note.ts";
import { relativeMarkdownLink } from "./inline.ts";

const kanji = "\\u3400-\\u9fff\\uf900-\\ufaff々〆ヶ";
const notation = new RegExp(
  `《《([^《》]+)》》|｜([^《》｜]+)《([^《》]+)》|([${kanji}]+)《([^《》]+)》`, "gu");

// アプリ内でコピーした直近の断片。クリップボードの文字列が一致するときだけ、スタイル付きで貼り付ける。
let copied: { text: string; rows: Row[] } | undefined;

export function copiedRows(state: EditorState, from: number, to: number): Row[] {
  const { doc } = state;
  const rows: Row[] = [];
  for (let n = doc.lineAt(from).number; n <= doc.lineAt(to).number; n++) {
    const line = doc.line(n);
    rows.push(sliceRow(readRow(state, n), Math.max(from, line.from) - line.from, Math.min(to, line.to) - line.from));
  }
  return rows;
}

export function rememberCopy(state: EditorState, from: number, to: number, text: string) {
  copied = { text, rows: copiedRows(state, from, to) };
}

export function forgetCopy() {
  copied = undefined;
}

// 装飾付きの行をクリップボードにも載せる。別のウィンドウや再起動後のノートへ貼り付けても装飾を保つため。
export const rowsType = "application/x-poem-rows";

export function rowsPayload(state: EditorState, from: number, to: number, text: string): string {
  return JSON.stringify({ text, rows: copiedRows(state, from, to) });
}

const kinds = ["text", "heading", "quote", "code"];
const isCount = (value: unknown) => Number.isInteger(value) && (value as number) >= 0;

// 他のアプリや別の版から来たデータで貼り付けが壊れないよう、行の形を確かめる。
function validRow(row: Row): boolean {
  if (!row || typeof row.text !== "string") return false;
  const { style, spans } = row;
  if (style !== undefined && !(typeof style === "object" && style && kinds.includes(style.kind) && isCount(style.depth)
    && (style.number === undefined || isCount(style.number)) && (style.level === undefined || isCount(style.level)))) return false;
  if (spans === undefined) return true;
  return Array.isArray(spans) && spans.every(span => span && (marks as readonly string[]).includes(span.mark)
    && Number.isInteger(span.from) && Number.isInteger(span.to) && 0 <= span.from && span.from < span.to && span.to <= row.text.length);
}

// タイトルは装飾を持てないので、ルビと傍点は《》記法の文字に戻す。
function notationRow(row: Row, before: string): Row {
  const kanjiOnly = /^[\u3400-\u9fff\uf900-\ufaff々〆ヶ]+$/u, kanjiEnd = /[\u3400-\u9fff\uf900-\ufaff々〆ヶ]$/u;
  const spans = row.spans ?? [];
  const rubies = spans.filter(span => span.mark === "ruby" && typeof span.value === "string" && span.value).sort((a, b) => a.from - b.from);
  const dots = spans.filter(span => span.mark === "emphasis" && span.value);
  const plain = (a: number, b: number) => {
    let out = "", at = a;
    for (const dot of dots) {
      const x = Math.max(dot.from, a), y = Math.min(dot.to, b);
      if (x >= y) continue;
      out += row.text.slice(at, x) + "《《" + row.text.slice(x, y) + "》》";
      at = y;
    }
    return out + row.text.slice(at, b);
  };
  let text = "", at = 0;
  for (const ruby of rubies) {
    if (ruby.from < at) continue;
    text += plain(at, ruby.from);
    const base = row.text.slice(ruby.from, ruby.to);
    const prior = (text || before).slice(-1);
    text += (kanjiOnly.test(base) && !kanjiEnd.test(prior) ? "" : "｜") + base + "《" + ruby.value + "》";
    at = ruby.to;
  }
  return { text: text + plain(at, row.text.length), style: row.style, spans: [] };
}

function clipboardRows(event: ClipboardEvent, text: string): Row[] | undefined {
  const raw = event.clipboardData?.getData(rowsType);
  if (!raw) return undefined;
  try {
    const payload = JSON.parse(raw) as { text?: unknown; rows?: unknown };
    if (payload.text !== text || !Array.isArray(payload.rows)) return undefined;
    const rows = payload.rows as Row[];
    return rows.every(validRow) ? rows : undefined;
  } catch { return undefined; }
}

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// 1行ぶんの文字列に、装飾をHTMLで付ける。
function inlineHtml(row: Row): string {
  const spans = row.spans ?? [];
  const cuts = new Set([0, row.text.length]);
  for (const span of spans) { cuts.add(span.from); cuts.add(span.to); }
  const points = [...cuts].sort((a, b) => a - b);
  let out = "";
  for (let i = 0; i + 1 < points.length; i++) {
    const from = points[i]!, to = points[i + 1]!;
    const raw = row.text.slice(from, to);
    if (!raw) continue;
    const active = spans.filter(span => span.from <= from && to <= span.to && span.value);
    const has = (mark: string) => active.find(span => span.mark === mark);
    let html = escapeHtml(raw);
    if (has("code")) html = `<code>${html}</code>`;
    const ruby = has("ruby");
    if (ruby && typeof ruby.value === "string") html = `<ruby>${html}<rt>${escapeHtml(ruby.value)}</rt></ruby>`;
    if (has("emphasis")) html = `<span style="text-emphasis: filled">${html}</span>`;
    if (has("underline")) html = `<u>${html}</u>`;
    if (has("strike")) html = `<s>${html}</s>`;
    if (has("italic")) html = `<i>${html}</i>`;
    if (has("bold")) html = `<b>${html}</b>`;
    const link = has("link");
    if (link && typeof link.value === "string") html = `<a href="${escapeHtml(link.value)}">${html}</a>`;
    out += html;
  }
  return out;
}

// 行の列を、見栄えを保ったHTMLにする。字下げは入れ子のリスト(番号付きは ol)、引用は blockquote、
// コードは pre にする。title が true のとき、最初の行(メモのタイトル)は見出しにする。
export function toHtml(rows: Row[], title = false): string {
  let out = "";
  const lists: string[] = [];
  const closeTo = (level: number) => {
    while (lists.length > level) out += `</li></${lists.pop()}>`;
  };
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    if (title && i === 0) {
      out += row.text ? `<h1>${inlineHtml(row)}</h1>` : "";
      continue;
    }
    const style = row.style ?? { kind: "text", depth: 0 };
    let body: string;
    if (style.kind === "code") {
      const lines = [row.text];
      while (i + 1 < rows.length && rows[i + 1]!.style?.kind === "code" && rows[i + 1]!.style?.depth === style.depth) lines.push(rows[++i]!.text);
      const language = style.lang ? ` class="language-${escapeHtml(style.lang)}"` : "";
      body = `<pre><code${language}>${escapeHtml(lines.join("\n"))}</code></pre>`;
    } else {
      const html = inlineHtml(row) || "<br>";
      const level = (style.level ?? 1) + 1;
      body = style.kind === "quote" ? `<blockquote>${html}</blockquote>` : style.kind === "heading" ? `<h${level}>${html}</h${level}>` : html;
    }
    if (style.depth === 0) {
      closeTo(0);
      out += style.kind === "text" ? `<p>${body}</p>` : body;
      continue;
    }
    const tag = style.number !== undefined ? "ol" : "ul";
    closeTo(style.depth);
    // コードは項目にせず、同じ階層の直前の項目の続きに入れる。項目にすると記号だけが空の行で残る。
    if (style.kind === "code" && lists.length === style.depth) {
      out += body;
      continue;
    }
    if (lists.length === style.depth) {
      // 同じ階層の続き。リストの種類が変わるときは、いったん閉じて開き直す。
      if (lists[style.depth - 1] === tag) out += "</li>";
      else out += `</li></${lists.pop()}>`;
    }
    // 途中の階層が抜けているときは、中身のない項目で埋める。
    while (lists.length < style.depth) {
      const level = lists.length + 1, kind = level === style.depth ? tag : "ul";
      out += kind === "ol" ? `<ol start="${style.number}">` : `<${kind}>`;
      lists.push(kind);
      if (level < style.depth) out += "<li>";
    }
    out += `<li>${body}`;
  }
  closeTo(0);
  return out;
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
  const prefix = sliceRow(readRow(state, startLine.number), 0, from - startLine.from);
  const suffix = sliceRow(readRow(state, endLine.number), to - endLine.from);
  const shift = prefix.style.depth - (rows[0]!.style?.depth ?? prefix.style.depth);
  // 見出しは階層0にしか置けないので、字下げされる見出しは同じ階層の通常の項目にする。
  const lines: Row[] = rows.map((row, index) => {
    if (index === 0) return startLine.number === 1 ? notationRow(row, prefix.text) : row;
    if (!row.style) return { ...row, style: prefix.style };
    const depth = Math.max(0, row.style.depth + shift);
    return { ...row, style: row.style.kind === "heading" && depth ? { kind: "text", depth } : { ...row.style, depth } };
  });
  const out = [join(prefix, lines[0]!), ...lines.slice(1)];
  const last = out.length - 1;
  let caret = out[last]!.text.length;
  for (let i = 0; i < last; i++) caret += out[i]!.text.length + 1;
  out[last] = join(out[last]!, suffix);
  // タイトル(1行目)は装飾を持てないので、後ろにつないだ文字の装飾も含めて文字だけを残す。
  if (startLine.number === 1) out[0] = { ...out[0]!, spans: [], style: prefix.style };
  // コード行は文字装飾を保存できないので、貼り付けた装飾を落とす。
  const cleaned = out.map(row => row.style?.kind === "code" && row.spans?.length ? { ...row, spans: [] } : row);
  return replaceRows(view, startLine.number, endLine.number + 1, cleaned, [caret, caret]);
}

// ペーストイベントの処理。リッチな貼り付けを行ったら true。
export function pasteRich(event: ClipboardEvent, view: EditorView, allowRelative = false) {
  const text = event.clipboardData?.getData("text/plain");
  if (!text) return false;
  let rows: Row[];
  const carried = clipboardRows(event, text) ?? (copied?.text === text ? structuredClone(copied.rows) : undefined);
  if (carried) {
    rows = carried;
    // Poem 形式では相対リンクを保存できないため、表示文字とほかの装飾だけを渡す。
    if (!allowRelative) for (const row of rows) {
      if (row.spans) row.spans = row.spans.filter(s => s.mark !== "link" || typeof s.value !== "string" || !relativeMarkdownLink(s.value));
    }
  }
  else if (text.includes("《")) rows = parseNotation(text);
  else return false;
  if (!insertRows(view, rows)) return false;
  event.preventDefault();
  return true;
}
