// 外部の Markdown ファイル(.md)と Poem の編集モデル(Row[])の相互変換。
// 開いたあとは Poem の通常エディタ(noteField)として編集し、保存時に一貫した Markdown へ書き戻す。
import type { EditorState } from "@codemirror/state";
import { escapeLead, markdownInline } from "./export-text.ts";
import { linkAddress, relativeMarkdownLink } from "./inline.ts";
import type { Mark, MarkValue, Row, RowStyle, Span } from "./note.ts";
import { readRows } from "./note.ts";

export interface MarkdownMeta {
  eol?: "\n" | "\r\n";
  finalNewline?: boolean;
  /** タイトルはエディタの1行目に固定されるので、その前の空行だけ退避する。 */
  beforeTitle?: string[];
  titleUnderline?: string;
  emptyTitle?: boolean;
  /** 先頭に YAML Frontmatter (--- ... ---) があればそのまま保持する。 */
  frontmatter?: string | undefined;
}

// エディタで1行に見えても、元ファイルでは複数行を占める記法。
interface MarkdownStyle extends RowStyle {
  underline?: string;
  fence?: { marker: string; empty: boolean; closed: boolean };
}

export interface ParsedMarkdown {
  rows: Row[];
  meta: MarkdownMeta;
}

const kanji = "\\u3400-\\u9fff\\uf900-\\ufaff々〆ヶ";
const kanjiChar = new RegExp(`[${kanji}]`, "u");
const aozoraRuby = new RegExp(`｜([^《》｜]+)《([^《》]+)》|([${kanji}]+)《([^《》]+)》`, "yu");
const fenceOpen = /^([ \t]*)(`{3,}|~{3,})([^\n]*)$/;
const atxHeading = /^(#{1,6})(?:[ \t]+(.*?))?[ \t]*#*$/;
const quoteLine = /^([ \t]*)>[ \t]?(.*)$/;
const bulletLine = /^([ \t]*)([-*+])[ \t]+(.*)$/;
const numberedLine = /^([ \t]*)(\d+)[.)][ \t]+(.*)$/;
const hrLine = /^[ \t]*(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const tableRow = /^[ \t]*\|.*\|[ \t]*$/;

/** インデント幅(タブは4空白扱い)。 */
function indentWidth(raw: string): number {
  let width = 0;
  for (const ch of raw) width += ch === "\t" ? 4 : 1;
  return width;
}

interface InlineChunk {
  text: string;
  spans: Span[];
}

function appendChunk(target: InlineChunk, chunk: InlineChunk, wrap?: { mark: Mark; value: MarkValue }) {
  const offset = target.text.length;
  target.text += chunk.text;
  for (const span of chunk.spans) {
    target.spans.push({ ...span, from: span.from + offset, to: span.to + offset });
  }
  if (wrap && chunk.text.length > 0) {
    target.spans.push({ mark: wrap.mark, value: wrap.value, from: offset, to: offset + chunk.text.length });
  }
}

function appendText(target: InlineChunk, text: string, mark?: { mark: Mark; value: MarkValue }) {
  if (!text) return;
  const offset = target.text.length;
  target.text += text;
  if (mark) target.spans.push({ mark: mark.mark, value: mark.value, from: offset, to: offset + text.length });
}

function unescapeHtmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&amp;/g, "&");
}

/** 1行のインライン Markdown を Poem の text + Span[] に変換する。 */
export function parseMarkdownInline(raw: string): InlineChunk {
  // export-text.ts が出力する行頭空白の文字参照を戻す。
  const input = raw.replace(/^(?:&#32;|&#9;)+/, lead => lead.replace(/&#32;/g, " ").replace(/&#9;/g, "\t"));
  // 行末のバックスラッシュは本数の偶奇で強制改行の意味が変わる。
  let end = input.length;
  while (end && input[end - 1] === "\\") end--;
  const parsed = parseInlineSlice(input.slice(0, end));
  parsed.text += input.slice(end);
  return parsed;
}

function parseInlineSlice(text: string): InlineChunk {
  const out: InlineChunk = { text: "", spans: [] };
  const len = text.length;
  let i = 0;

  const isEscaped = (pos: number) => {
    let slashes = 0;
    for (let k = pos - 1; k >= 0 && text[k] === "\\"; k--) slashes++;
    return slashes % 2 === 1;
  };

  while (i < len) {
    const ch = text[i]!;

    // バックスラッシュによるエスケープ
    if (ch === "\\" && i + 1 < len && /^[\\`*_{}[\]()#+\-.!~|<>]$/.test(text[i + 1]!)) {
      appendText(out, text[i + 1]!);
      i += 2;
      continue;
    }

    // インラインコード (`...` / ``...``)
    if (ch === "`") {
      let ticks = 1;
      while (i + ticks < len && text[i + ticks] === "`") ticks++;
      const fence = "`".repeat(ticks);
      let close = text.indexOf(fence, i + ticks);
      while (close >= 0 && (text[close - 1] === "`" || text[close + ticks] === "`")) {
        close = text.indexOf(fence, close + 1);
      }
      if (close > i + ticks) {
        let code = text.slice(i + ticks, close);
        if (code.length >= 2 && code.startsWith(" ") && code.endsWith(" ") && /[^ ]/.test(code)) {
          code = code.slice(1, -1);
        }
        appendText(out, code, { mark: "code", value: true });
        i = close + ticks;
        continue;
      }
    }

    // 画像 ![alt](url) は Poem に画像モデルがないためそのまま文字列として保つ。
    if (ch === "!" && text[i + 1] === "[") {
      const closeBracket = findMatching(text, i + 1, "[", "]");
      if (closeBracket > i + 1 && text[closeBracket + 1] === "(") {
        const closeParen = findMatching(text, closeBracket + 1, "(", ")");
        if (closeParen > closeBracket + 1) {
          appendText(out, text.slice(i, closeParen + 1));
          i = closeParen + 1;
          continue;
        }
      }
    }

    // リンク [label](url)
    if (ch === "[") {
      const closeBracket = findMatching(text, i, "[", "]");
      if (closeBracket > i + 1 && text[closeBracket + 1] === "(") {
        const closeParen = findMatching(text, closeBracket + 1, "(", ")");
        if (closeParen > closeBracket + 2) {
          const innerRaw = text.slice(i + 1, closeBracket);
          const urlRaw = text.slice(closeBracket + 2, closeParen).trim();
          const cleaned = urlRaw.startsWith("<") && urlRaw.endsWith(">") ? urlRaw.slice(1, -1) : urlRaw.split(/\s+/)[0] ?? "";
          const relative = urlRaw === cleaned || urlRaw === `<${cleaned}>` ? relativeMarkdownLink(cleaned) : null;
          const parsed = linkAddress(cleaned) ?? relative;
          if (parsed) {
            appendChunk(out, parseInlineSlice(innerRaw), { mark: "link", value: parsed.href });
            i = closeParen + 1;
            continue;
          }
        }
      }
    }

    // オートリンク <https://...>
    if (ch === "<") {
      const auto = /^<(https?:\/\/[^\s<>]+)>/i.exec(text.slice(i));
      if (auto) {
        const parsed = linkAddress(auto[1]!);
        if (parsed) {
          appendText(out, auto[1]!, { mark: "link", value: parsed.href });
          i += auto[0].length;
          continue;
        }
      }
      // <u>...</u>
      if (text.startsWith("<u>", i)) {
        const close = text.indexOf("</u>", i + 3);
        if (close > i + 3) {
          appendChunk(out, parseInlineSlice(text.slice(i + 3, close)), { mark: "underline", value: true });
          i = close + 4;
          continue;
        }
      }
      // <span style="text-emphasis: filled">...</span>
      const empTag = /^<span\s+style="text-emphasis:\s*filled">/i.exec(text.slice(i));
      if (empTag) {
        const close = text.indexOf("</span>", i + empTag[0].length);
        if (close > i + empTag[0].length) {
          appendChunk(out, parseInlineSlice(text.slice(i + empTag[0].length, close)), { mark: "emphasis", value: true });
          i = close + 7;
          continue;
        }
      }
      // <ruby>base<rt>reading</rt></ruby>
      if (text.startsWith("<ruby>", i)) {
        const close = text.indexOf("</ruby>", i + 6);
        if (close > i + 6) {
          const body = text.slice(i + 6, close);
          const rt = /^([\s\S]*?)<rt>([\s\S]*?)<\/rt>$/.exec(body);
          if (rt && rt[1] && rt[2]) {
            appendChunk(out, parseInlineSlice(rt[1]), { mark: "ruby", value: unescapeHtmlEntities(rt[2]) });
            i = close + 7;
            continue;
          }
        }
      }
    }

    // 傍点 《《...》》
    if (ch === "《" && text[i + 1] === "《") {
      const close = text.indexOf("》》", i + 2);
      if (close > i + 2) {
        appendChunk(out, parseInlineSlice(text.slice(i + 2, close)), { mark: "emphasis", value: true });
        i = close + 2;
        continue;
      }
    }

    // 青空ルビ ｜親文字《よみ》 / 漢字《よみ》 (sticky マッチで O(1) 判定)
    if (ch === "｜" || kanjiChar.test(ch)) {
      aozoraRuby.lastIndex = i;
      const match = aozoraRuby.exec(text);
      if (match) {
        const base = match[1] ?? match[3]!;
        const reading = match[2] ?? match[4]!;
        appendChunk(out, parseInlineSlice(base), { mark: "ruby", value: reading });
        i += match[0].length;
        continue;
      }
    }

    // 取り消し線 ~~...~~
    if (ch === "~" && text[i + 1] === "~" && text[i + 2] && !/\s/.test(text[i + 2]!)) {
      let close = text.indexOf("~~", i + 2);
      while (close >= 0 && (isEscaped(close) || /\s/.test(text[close - 1]!))) {
        close = text.indexOf("~~", close + 2);
      }
      if (close > i + 2) {
        appendChunk(out, parseInlineSlice(text.slice(i + 2, close)), { mark: "strike", value: true });
        i = close + 2;
        continue;
      }
    }

    // 太字+斜体 ***...*** または ___...___
    if ((ch === "*" || ch === "_") && text[i + 1] === ch && text[i + 2] === ch && text[i + 3] && !/\s/.test(text[i + 3]!)) {
      const intraword = ch === "_" && i > 0 && /[A-Za-z0-9]/.test(text[i - 1]!);
      if (!intraword) {
        const delim = ch.repeat(3);
        let close = text.indexOf(delim, i + 3);
        while (close >= 0 && (isEscaped(close) || /\s/.test(text[close - 1]!))) {
          close = text.indexOf(delim, close + 1);
        }
        if (close > i + 3) {
          const inner = parseInlineSlice(text.slice(i + 3, close));
          const offset = out.text.length;
          appendChunk(out, inner, { mark: "bold", value: true });
          if (inner.text.length > 0) {
            out.spans.push({ mark: "italic", value: true, from: offset, to: offset + inner.text.length });
          }
          i = close + 3;
          continue;
        }
      }
    }

    // 太字 **...** または __...__ (**a*b*** のように末尾が *** になる重なりも扱う)
    if ((ch === "*" || ch === "_") && text[i + 1] === ch && text[i + 2] && !/\s/.test(text[i + 2]!)) {
      const intraword = ch === "_" && i > 0 && /[A-Za-z0-9]/.test(text[i - 1]!);
      if (!intraword) {
        const delim = ch + ch;
        let close = -1;
        for (let pos = text.indexOf(delim, i + 2); pos >= 0; pos = text.indexOf(delim, pos + 1)) {
          if (isEscaped(pos)) continue;
          let runEnd = pos + 2;
          while (runEnd < len && text[runEnd] === ch) runEnd++;
          const runLen = runEnd - pos;
          // *** のときは内側の * を残し、末尾2文字で太字を閉じる。
          const candidate = runLen >= 3 ? runEnd - 2 : pos;
          if (candidate > i + 2 && !/\s/.test(text[candidate - 1]!) &&
            !(ch === "_" && runEnd < len && /[A-Za-z0-9]/.test(text[runEnd]!))) {
            close = candidate;
            break;
          }
          pos = runEnd - 1;
        }
        if (close > i + 2) {
          appendChunk(out, parseInlineSlice(text.slice(i + 2, close)), { mark: "bold", value: true });
          i = close + 2;
          continue;
        }
      }
    }

    // 斜体 *...* または _..._ (内側の **bold** を飛ばして単一の * で閉じる)
    if ((ch === "*" || ch === "_") && text[i + 1] !== ch && text[i + 1] && !/\s/.test(text[i + 1]!)) {
      const intraword = ch === "_" && i > 0 && /[A-Za-z0-9]/.test(text[i - 1]!);
      if (!intraword) {
        let close = -1;
        for (let pos = text.indexOf(ch, i + 1); pos >= 0; pos = text.indexOf(ch, pos + 1)) {
          if (isEscaped(pos)) continue;
          let runEnd = pos + 1;
          while (runEnd < len && text[runEnd] === ch) runEnd++;
          const runLen = runEnd - pos;
          // 偶数長(** 等)は内側の太字記号なので閉じずに飛ばす。
          if (runLen % 2 === 1) {
            const candidate = runEnd - 1;
            if (candidate > i + 1 && !/\s/.test(text[candidate - 1]!) &&
              !(ch === "_" && runEnd < len && /[A-Za-z0-9]/.test(text[runEnd]!))) {
              close = candidate;
              break;
            }
          }
          pos = runEnd - 1;
        }
        if (close > i + 1) {
          appendChunk(out, parseInlineSlice(text.slice(i + 1, close)), { mark: "italic", value: true });
          i = close + 1;
          continue;
        }
      }
    }

    appendText(out, ch);
    i++;
  }
  return out;
}

function findMatching(text: string, openPos: number, openChar: string, closeChar: string): number {
  let depth = 0;
  for (let i = openPos + 1; i < text.length; i++) {
    if (text[i] === "\\" && i + 1 < text.length) { i++; continue; }
    if (text[i] === openChar) depth++;
    else if (text[i] === closeChar) {
      if (depth === 0) return i;
      depth--;
    }
  }
  return -1;
}

/** Markdown 文字列を Poem の Row[] とメタ情報に変換する。 */
export function parseMarkdownToNote(raw: string): ParsedMarkdown {
  const normalized = raw.replace(/\r\n/g, "\n");
  const allLines = normalized.endsWith("\n") ? normalized.slice(0, -1).split("\n") : normalized.split("\n");
  const meta: MarkdownMeta = {
    eol: raw[raw.indexOf("\n") - 1] === "\r" ? "\r\n" : "\n",
    finalNewline: normalized.endsWith("\n"),
  };
  let i = 0;

  // 先頭の YAML Frontmatter は本文に含めず退避し、保存時に先頭へ戻す。
  if (allLines.length >= 2 && allLines[0] === "---") {
    let close = -1;
    for (let j = 1; j < allLines.length; j++) {
      if (allLines[j] === "---" || allLines[j] === "...") { close = j; break; }
    }
    if (close > 0) {
      meta.frontmatter = allLines.slice(0, close + 1).join("\n");
      i = close + 1;
    }
  }

  const start = i;
  while (i < allLines.length && allLines[i]!.trim() === "") i++;

  // Poem の1行目はタイトル(# 相当)。先頭が # 見出しならタイトル行にし、そうでなければ空タイトルにする。
  let titleRow: Row = { text: "" };
  const titleIndex = i;
  if (i < allLines.length) {
    const first = atxHeading.exec(allLines[i]!);
    if (first && first[1]!.length === 1) {
      const parsed = parseMarkdownInline(first[2] ?? "");
      titleRow = { text: parsed.text, ...(parsed.spans.length ? { spans: parsed.spans } : {}) };
      if (!parsed.text) meta.emptyTitle = true;
      i++;
    } else if (i + 1 < allLines.length && allLines[i]!.trim() && /^=+[ \t]*$/.test(allLines[i + 1]!)) {
      const parsed = parseMarkdownInline(allLines[i]!.trim());
      titleRow = { text: parsed.text, ...(parsed.spans.length ? { spans: parsed.spans } : {}) };
      meta.titleUnderline = allLines[i + 1]!;
      i += 2;
    }
  }

  if (i === titleIndex) i = start;
  else if (titleIndex > start) meta.beforeTitle = allLines.slice(start, titleIndex);

  const body: Row[] = [];
  // リストのインデント幅 → 階層(1始まり)の対応。2空白・4空白のどちらのネストにも対応する。
  const indentStack: number[] = [];
  let lastListDepth = 0;

  const listDepthFor = (width: number): number => {
    while (indentStack.length && indentStack.at(-1)! > width) indentStack.pop();
    if (!indentStack.length || indentStack.at(-1)! < width) indentStack.push(width);
    lastListDepth = indentStack.length;
    return lastListDepth;
  };

  for (; i < allLines.length; i++) {
    const line = allLines[i]!;

    // 空行も編集可能な行として残す。連続分はまとめて処理する。
    if (line.trim() === "") {
      // 次の非空行がインデントされたコードフェンスならリストの続きとして深さを保つ。
      do {
        body.push({ text: allLines[i]! });
        i++;
      } while (i < allLines.length && allLines[i]!.trim() === "");
      const next = allLines[i] ?? "";
      i--;
      if (!fenceOpen.test(next) || indentWidth(/^([ \t]*)/.exec(next)![1]!) === 0) {
        if (!bulletLine.test(next) && !numberedLine.test(next)) {
          indentStack.length = 0;
          lastListDepth = 0;
        }
      }
      continue;
    }

    // コードフェンス(トップレベルまたはリスト内)
    const fOpen = fenceOpen.exec(line);
    if (fOpen) {
      const leadWidth = indentWidth(fOpen[1]!);
      const marker = fOpen[2]!;
      const info = fOpen[3]!.trim();
      if (!(marker[0] === "`" && info.includes("`"))) {
        const lang = info.split(/\s+/)[0] || undefined;
        const depth = leadWidth > 0 && lastListDepth > 0 ? lastListDepth : 0;
        const codeLines: string[] = [];
        for (i++; i < allLines.length; i++) {
          const cur = allLines[i]!;
          const fClose = /^([ \t]*)(`{3,}|~{3,})[ \t]*$/.exec(cur);
          if (fClose && fClose[2]![0] === marker[0] && fClose[2]!.length >= marker.length) break;
          // リスト内のコードブロックは開始フェンスと同じインデントを剥がす。
          codeLines.push(leadWidth > 0 ? stripIndent(cur, leadWidth) : cur);
        }
        const style: MarkdownStyle = {
          kind: "code", depth, lang,
          fence: { marker, empty: !codeLines.length, closed: i < allLines.length },
        };
        if (!codeLines.length) body.push({ text: "", style });
        else for (const code of codeLines) body.push({ text: code, style });
        continue;
      }
    }

    // 見出し (ATX: # 〜 ######)
    const hMatch = atxHeading.exec(line);
    if (hMatch) {
      indentStack.length = 0;
      lastListDepth = 0;
      const hashes = hMatch[1]!.length;
      // Poem の本文見出しは level 1(##) 〜 3(####)。# が本文中に来た場合も level 1 に収める。
      const level = Math.max(1, Math.min(3, hashes - 1));
      const parsed = parseMarkdownInline(hMatch[2] ?? "");
      body.push({ text: parsed.text, style: { kind: "heading", depth: 0, level }, spans: parsed.spans });
      continue;
    }

    // Setext 見出し (下線 === / ---)
    if (i + 1 < allLines.length && !hrLine.test(line) && !quoteLine.test(line) && !bulletLine.test(line) && !numberedLine.test(line)) {
      const under = allLines[i + 1]!;
      if (/^=+[ \t]*$/.test(under) || /^-{2,}[ \t]*$/.test(under)) {
        indentStack.length = 0;
        lastListDepth = 0;
        const parsed = parseMarkdownInline(line.trim());
        const style: MarkdownStyle = { kind: "heading", depth: 0, level: 1, underline: under };
        body.push({ text: parsed.text, style, spans: parsed.spans });
        i++;
        continue;
      }
    }

    // 水平線
    if (hrLine.test(line)) {
      indentStack.length = 0;
      lastListDepth = 0;
      body.push({ text: line.trim(), style: { kind: "text", depth: 0 } });
      continue;
    }

    // テーブル行はパイプ構造を壊さずそのまま保持する。
    if (tableRow.test(line)) {
      indentStack.length = 0;
      lastListDepth = 0;
      body.push({ text: line, style: { kind: "text", depth: 0 } });
      continue;
    }

    // 引用 (> ...)
    const qMatch = quoteLine.exec(line);
    if (qMatch) {
      indentStack.length = 0;
      lastListDepth = 0;
      const inner = qMatch[2]!;
      const parsed = parseMarkdownInline(inner);
      body.push({ text: parsed.text, style: { kind: "quote", depth: 0 }, spans: parsed.spans });
      continue;
    }

    // 箇条書き (- / * / +)
    const bMatch = bulletLine.exec(line);
    if (bMatch) {
      const depth = listDepthFor(indentWidth(bMatch[1]!));
      const content = bMatch[3]!;
      const qInner = /^>[ \t]?(.*)$/.exec(content);
      if (qInner) {
        const parsed = parseMarkdownInline(qInner[1]!);
        body.push({ text: parsed.text, style: { kind: "quote", depth }, spans: parsed.spans });
      } else {
        const parsed = parseMarkdownInline(content);
        body.push({ text: parsed.text, style: { kind: "text", depth }, spans: parsed.spans });
      }
      continue;
    }

    // 番号付きリスト (1. / 1))
    const nMatch = numberedLine.exec(line);
    if (nMatch) {
      const depth = listDepthFor(indentWidth(nMatch[1]!));
      const number = Number(nMatch[2]);
      const content = nMatch[3]!;
      const qInner = /^>[ \t]?(.*)$/.exec(content);
      if (qInner) {
        const parsed = parseMarkdownInline(qInner[1]!);
        body.push({ text: parsed.text, style: { kind: "quote", depth, number }, spans: parsed.spans });
      } else {
        const parsed = parseMarkdownInline(content);
        body.push({ text: parsed.text, style: { kind: "text", depth, number }, spans: parsed.spans });
      }
      continue;
    }

    // 通常の段落
    indentStack.length = 0;
    lastListDepth = 0;
    const parsed = parseMarkdownInline(line);
    body.push({ text: parsed.text, style: { kind: "text", depth: 0 }, spans: parsed.spans });
  }

  return {
    rows: [titleRow, ...body],
    meta,
  };
}

function stripIndent(line: string, maxWidth: number): string {
  let width = 0;
  let idx = 0;
  while (idx < line.length && width < maxWidth) {
    if (line[idx] === " ") { width += 1; idx++; }
    else if (line[idx] === "\t") { width += 4; idx++; }
    else break;
  }
  return line.slice(idx);
}

/**
 * 1行の中で、画像記法 `![alt](url)` や Poem の linkAddress が扱わない相対・アンカーリンク `[label](path)` のように
 * 装飾スパンと重ならない生 Markdown 断片をプレースホルダへ置き換え、過剰エスケープを防ぐ。
 */
function protectInlineSyntax(row: Row, protect: (raw: string) => string): Row {
  const spans = row.spans ?? [];
  const text = row.text;
  const ranges: { from: number; to: number }[] = [];
  for (let i = 0; i < text.length;) {
    const ch = text[i]!;
    if (ch === "!" && text[i + 1] === "[") {
      const cb = findMatching(text, i + 1, "[", "]");
      if (cb > i + 1 && text[cb + 1] === "(") {
        const cp = findMatching(text, cb + 1, "(", ")");
        if (cp > cb + 1) {
          ranges.push({ from: i, to: cp + 1 });
          i = cp + 1;
          continue;
        }
      }
    } else if (ch === "[") {
      const cb = findMatching(text, i, "[", "]");
      if (cb > i + 1 && text[cb + 1] === "(") {
        const cp = findMatching(text, cb + 1, "(", ")");
        if (cp > cb + 2) {
          const href = text.slice(cb + 2, cp).trim();
          // http(s)/poem 以外の相対パス・アンカーリンクはそのまま生記法として保護する。
          if (href && !linkAddress(href)) {
            ranges.push({ from: i, to: cp + 1 });
            i = cp + 1;
            continue;
          }
        }
      }
    }
    i++;
  }
  let end = text.length;
  while (end && text[end - 1] === "\\") end--;
  if (end < text.length) ranges.push({ from: end, to: text.length });
  const safe = ranges.filter(r => !spans.some(s => s.from < r.to && s.to > r.from));
  if (!safe.length) return row;

  let nextText = "";
  let cursor = 0;
  const shifts: { at: number; delta: number }[] = [];
  for (const r of safe) {
    nextText += text.slice(cursor, r.from);
    const raw = text.slice(r.from, r.to);
    const token = protect(raw);
    nextText += token;
    shifts.push({ at: r.from, delta: token.length - raw.length });
    cursor = r.to;
  }
  nextText += text.slice(cursor);
  const mapPos = (pos: number) => {
    let out = pos;
    for (const s of shifts) if (pos > s.at) out += s.delta;
    return out;
  };
  return {
    ...row,
    text: nextText,
    spans: spans.map(s => ({ ...s, from: mapPos(s.from), to: mapPos(s.to) })),
  };
}

// Markdown の一時編集では、コピー用の toMarkdown と異なり段落間の空行を補わない。
function sourceLines(rows: Row[], meta: MarkdownMeta): string[] {
  const lines = meta.frontmatter ? [meta.frontmatter] : [];
  for (const blank of meta.beforeTitle ?? []) lines.push(blank);
  const title = rows[0];
  if (title?.text) {
    if (meta.titleUnderline) lines.push(markdownInline(title), meta.titleUnderline);
    else lines.push(`# ${markdownInline(title)}`);
  } else if (meta.emptyTitle) lines.push("#");

  const markerWidths: number[] = [];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i]!;
    const style: MarkdownStyle = row.style ?? { kind: "text", depth: 0 };
    const indent = "    ".repeat(Math.max(0, style.depth - 1));
    if (style.kind === "code") {
      const code = [row.text];
      // 空のフェンスと空行1つのフェンスを区別し、隣接する同じ言語のブロックも分ける。
      while (i + 1 < rows.length) {
        const next: MarkdownStyle | undefined = rows[i + 1]!.style;
        if (next?.kind !== "code" || next.depth !== style.depth || next.lang !== style.lang) break;
        if (next.fence && next.fence !== style.fence) break;
        code.push(rows[++i]!.text);
      }
      const prefix = style.depth ? indent + " ".repeat(markerWidths[style.depth] ?? 2) : "";
      const marker = style.fence?.marker ?? "```";
      let width = marker.length;
      for (const line of code) {
        const run = /^\s*(`+|~+)/.exec(line)?.[1];
        if (run && run[0] === marker[0]) width = Math.max(width, run.length + 1);
      }
      const fence = marker[0]!.repeat(width);
      lines.push(prefix + fence + (style.lang ?? ""));
      if (!(style.fence?.empty && code.length === 1 && !code[0])) {
        for (const line of code) lines.push(prefix + line);
      }
      if (style.fence?.closed !== false || i + 1 < rows.length) lines.push(prefix + fence);
      continue;
    }
    const inline = markdownInline(row);
    if (style.kind === "heading") {
      if (style.underline && inline) lines.push(inline, style.underline);
      else lines.push("#".repeat((style.level ?? 1) + 1) + (inline ? " " + inline : ""));
      continue;
    }
    const marker = style.number === undefined ? "- " : `${style.number}. `;
    if (style.depth) markerWidths[style.depth] = marker.length;
    const text = inline.trim() ? escapeLead(inline) : inline;
    const body = style.kind === "quote" ? (text ? "> " + text : ">") : text;
    lines.push(style.depth ? indent + marker + body : body);
  }
  return lines;
}

/** Poem の Row[] とメタ情報から一時ファイル保存用の Markdown を作る。 */
export function serializeRowsToMarkdown(rows: Row[], meta?: MarkdownMeta): string {
  // 装飾を持たない特殊行(テーブル・水平線・タスクリスト・画像・相対リンク)が過剰エスケープされないよう保護トークンを使う。
  const rawPlaceholders = new Map<string, string>();
  let seq = 0;
  const protect = (raw: string) => {
    const token = `\u0002POEMRAW${seq++}\u0003`;
    rawPlaceholders.set(token, raw);
    return token;
  };

  const prepared: Row[] = rows.map((row, index) => {
    if (index === 0) return row;
    const style = row.style ?? { kind: "text", depth: 0 };
    if (style.kind === "code") return row;
    const noSpans = !row.spans || row.spans.length === 0;
    if (style.kind === "text" && style.depth === 0 && noSpans) {
      if (tableRow.test(row.text)) return { ...row, text: protect(row.text) };
      if (hrLine.test(row.text)) return { ...row, text: protect(row.text) };
    }
    let next = row;
    if (style.kind === "text" && style.depth > 0 && style.number === undefined) {
      const task = /^(\[[ xX]\] )([\s\S]*)$/.exec(row.text);
      if (task) {
        const prefix = task[1]!;
        const token = protect(prefix);
        const spans = (row.spans ?? [])
          .filter(s => s.to > prefix.length)
          .map(s => ({ ...s, from: Math.max(0, s.from - prefix.length) + token.length, to: s.to - prefix.length + token.length }));
        next = { ...row, text: token + task[2]!, spans };
      }
    }
    return protectInlineSyntax(next, raw => protect(raw));
  });

  const lines = sourceLines(prepared, meta ?? {});
  if (meta?.finalNewline !== false) lines.push("");
  const md = lines.join("\n").replace(/\u0002POEMRAW\d+\u0003/g, token => rawPlaceholders.get(token) ?? token);
  return meta?.eol === "\r\n" ? md.replaceAll("\n", "\r\n") : md;
}

export function serializeStateToMarkdown(state: EditorState, meta?: MarkdownMeta): string {
  const rows = readRows(state, 1, state.doc.lines + 1);
  return serializeRowsToMarkdown(rows, meta);
}
