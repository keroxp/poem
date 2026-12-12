// 本文を、他のアプリへ貼り付けるための文字列にする。Markdown と Scrapbox の2形式。
// 1行目(メモのタイトル)は、Markdown では見出し、Scrapbox ではページのタイトル(1行目)になる。
import type { Mark, MarkValue, Row, Span } from "./note.ts";

type Segment = { text: string; marks: Partial<Record<Mark, MarkValue>> };

const kanji = /^[㐀-鿿豈-﫿々〆ヶ]+$/u;
const kanjiEnd = /[㐀-鿿豈-﫿々〆ヶ]$/u;

// 行を、装飾の組み合わせが同じ区間に分ける。
function segments(row: Row): Segment[] {
  const spans = (row.spans ?? []).filter(span => span.value);
  const cuts = new Set([0, row.text.length]);
  for (const span of spans) { cuts.add(span.from); cuts.add(span.to); }
  const points = [...cuts].sort((a, b) => a - b);
  const out: Segment[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const from = points[i]!, to = points[i + 1]!;
    if (from >= to) continue;
    const marks: Segment["marks"] = {};
    for (const span of spans as Span[]) if (span.from <= from && to <= span.to) marks[span.mark] = span.value;
    out.push({ text: row.text.slice(from, to), marks });
  }
  return out;
}

// 同じ値の装飾が続く区間をまとめて、外側の装飾から順に包む。
type Open = (mark: Mark, value: MarkValue, inner: string, before: string) => string;
type Leaf = (parts: Segment[], before: string) => string;

function wrap(parts: Segment[], order: Mark[], open: Open, leaf: Leaf, previous = ""): string {
  const [mark, ...rest] = order;
  if (!mark) return leaf(parts, previous);
  let out = "";
  for (let i = 0; i < parts.length;) {
    const value = parts[i]!.marks[mark];
    let j = i + 1;
    while (j < parts.length && parts[j]!.marks[mark] === value) j++;
    const run = parts.slice(i, j);
    const before = previous + out;
    const inner = wrap(run, rest, open, leaf, before);
    out += value ? open(mark, value, inner, before) : inner;
    i = j;
  }
  return out;
}

// 前後の空白は記号の外に出す(記号の内側に空白があると、装飾として読まれない)。
function padded(inner: string, make: (core: string) => string) {
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(inner)!;
  return match[2] ? match[1] + make(match[2]) + match[3] : inner;
}

// ルビは 親文字《よみ》。親文字が漢字だけでないとき、または直前が漢字のときは、親文字の前に ｜ を付ける。
const rubyText = (base: string, reading: string, before: string) =>
  (kanji.test(base) && !kanjiEnd.test(before.slice(-1)) ? "" : "｜") + base + "《" + reading + "》";

const numberText = (style: NonNullable<Row["style"]>) => style.number !== undefined ? `${style.number}. ` : "";

const codeLines = (rows: Row[], i: number) => {
  const style = rows[i]!.style!;
  const lines = [rows[i]!.text];
  while (i + 1 < rows.length && rows[i + 1]!.style?.kind === "code" && rows[i + 1]!.style?.depth === style.depth) lines.push(rows[++i]!.text);
  return { lines, last: i };
};

// ---- Markdown ----

// ルビとリンクは分けない。外側に置き、装飾はその内側で区切る。
const markdownOrder: Mark[] = ["link", "ruby", "bold", "italic", "strike", "underline", "emphasis"];

const escapeMarkdown = (text: string) => text.replace(/[\\`*_[\]<~|]/g, "\\$&");

// コードは中身をそのまま入れる。バッククォートが中にあれば、外側を長くする。
const codeSpan = (text: string) => {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map(run => run.length));
  const fence = "`".repeat(longest + 1);
  return /^`|`$/.test(text) ? `${fence} ${text} ${fence}` : `${fence}${text}${fence}`;
};

function markdownInline(row: Row): string {
  const open: Open = (mark, value, inner) => {
    switch (mark) {
      case "bold": return padded(inner, core => `**${core}**`);
      case "italic": return padded(inner, core => `*${core}*`);
      case "strike": return padded(inner, core => `~~${core}~~`);
      case "underline": return `<u>${inner}</u>`;
      case "emphasis": return `<span style="text-emphasis: filled">${inner}</span>`;
      case "ruby": return typeof value === "string" ? `<ruby>${inner}<rt>${escapeHtml(value)}</rt></ruby>` : inner;
      // メモ間のリンク(poem://)は、貼り付け先では開けないので、文字だけにする。
      case "link": return typeof value === "string" && !value.startsWith("poem:") ? `\u0001[${inner}](${markdownUrl(value)})` : inner;
      default: return inner;
    }
  };
  const out = wrap(segments(row), markdownOrder, open,
    parts => parts.map(part => part.marks.code ? codeSpan(part.text) : escapeMarkdown(part.text)).join(""));
  // リンクの直前の ! は、画像の記法になるので逃がす。
  return out.replace(/!\u0001/g, "\\!").replace(/\u0001/g, "");
}

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const markdownUrl = (url: string) => /[\s()<>]/.test(url) ? `<${url.replace(/[<>]/g, encodeURIComponent)}>` : url;

// 行頭に来ると記法として読まれる文字を、逃がす。
function escapeLead(text: string) {
  // 行頭の空白(4つ以上はコードブロックになる)は、そのまま保つために文字参照にする。
  text = text.replace(/^[ \t]+/, spaces => spaces.replace(/ /g, "&#32;").replace(/\t/g, "&#9;"));
  if (/^(?:-{3,}|={3,}|\*{3,}|_{3,})\s*$/.test(text)) return `\\${text}`;
  return text.replace(/^(\s*)(#{1,6}(?=\s|$)|[-+>](?=\s|$)|>|\d+(?=[.)](?:\s|$)))/u, (_, space: string, lead: string) =>
    /^\d/.test(lead) ? `${space}${lead}\\` : `${space}\\${lead}`);
}

export function toMarkdown(rows: Row[]): string {
  const out: string[] = [];
  // 直前の行の種類。リスト・引用の続きは空行を空けず、ほかのブロックの間は空行で区切る。
  type Kind = "none" | "title" | "list" | "quote" | "block";
  let previous = "none" as Kind;
  const push = (lines: string[], kind: Kind) => {
    if (out.length && !(kind === "list" && previous === "list")) out.push("");
    out.push(...lines);
    previous = kind;
  };
  const markerWidth: number[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    if (i === 0) {
      if (row.text) push([`# ${markdownInline({ text: row.text, spans: row.spans ?? [] })}`], "title");
      continue;
    }
    const style = row.style ?? { kind: "text", depth: 0 };
    const indent = "    ".repeat(Math.max(0, style.depth - 1));
    const marker = style.depth > 0 ? (style.number !== undefined ? `${style.number}. ` : "- ") : "";
    if (style.depth > 0 && style.kind !== "code") markerWidth[style.depth] = marker.length;
    // コードは直前の項目の中身の位置にそろえる。
    const contentIndent = style.depth > 0 ? indent + " ".repeat(markerWidth[style.depth] ?? 2) : "";
    if (style.kind === "code") {
      const { lines, last } = codeLines(rows, i);
      i = last;
      const longest = Math.max(2, ...lines.map(line => /^\s*(`+)/.exec(line)?.[1]?.length ?? 0));
      const fence = "`".repeat(longest + 1);
      const body = [fence + (style.lang ?? ""), ...lines, fence];
      if (style.depth > 0) {
        // コードは項目の続きに入れる(項目の記号は付けない)。
        push(body.map(line => contentIndent + line), "list");
      } else push(body, "block");
      continue;
    }
    const inline = markdownInline(row);
    // 見出しは、タイトル(#)の下の段階として ## から書く。
    if (style.kind === "heading") {
      if (row.text) push([`${"#".repeat((style.level ?? 1) + 1)} ${inline}`], "block");
      continue;
    }
    const text = style.kind === "quote" ? `> ${escapeLead(inline)}` : inline;
    if (style.depth > 0) {
      push([`${indent}${marker}${style.kind === "quote" ? text : escapeLead(text)}`], "list");
    } else if (style.kind === "quote") {
      // 連続する引用は、空の引用行で段落を分ける。
      if (previous === "quote") out.push(">", text);
      else push([text], "quote");
    } else if (row.text) {
      push([escapeLead(text)], "block");
    }
    // 空の行は出さない(Markdown では、ブロックの間の空行が段落の区切りになる)。
  }
  return out.join("\n") + "\n";
}

// ---- Scrapbox ----

const scrapboxOrder: Mark[] = ["link", "ruby", "emphasis"];

// Scrapbox の [ ] は、中に入れる文字を逃がせない。本文の [ ] は全角にする。
const scrapboxText = (text: string) => text.replace(/\[/g, "［").replace(/\]/g, "］");

function scrapboxInline(row: Row): string {
  // リンクの文字の中には、[ ] の記法を入れられない。リンクの中の装飾は落とす。
  const parts = segments(row).map(part => part.marks.link
    ? { ...part, marks: { ...part.marks, bold: false, italic: false, strike: false, underline: false } } : part);
  const open: Open = (mark, value, inner, before) => {
    switch (mark) {
      case "emphasis": return `《《${inner}》》`;
      case "ruby": return typeof value === "string" ? rubyText(inner, value, before) : inner;
      case "link": {
        if (typeof value !== "string") return inner;
        const title = internalTitle(value);
        return title !== undefined ? `[${title}]` : padded(inner, core => `[${core} ${value}]`);
      }
      default: return inner;
    }
  };
  const plain = (part: Segment) => part.marks.code ? `\`${part.text}\`` : scrapboxText(part.text);
  // 太字・斜体・取り消し線・下線は、[*/-_ 文字] の1つの記号にまとめる。同じ組み合わせが続く区間ごとに包む。
  const key = (part: Segment) => `${part.marks.bold ? "*" : ""}${part.marks.italic ? "/" : ""}${part.marks.strike ? "-" : ""}${part.marks.underline ? "_" : ""}`;
  const leaf: Leaf = items => {
    let out = "";
    for (let i = 0; i < items.length;) {
      const k = key(items[i]!);
      let j = i + 1;
      while (j < items.length && key(items[j]!) === k) j++;
      const inner = items.slice(i, j).map(plain).join("");
      out += k ? padded(inner, core => `[${k} ${core}]`) : inner;
      i = j;
    }
    return out;
  };
  return wrap(parts, scrapboxOrder, open, leaf);
}

function internalTitle(url: string) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "poem:" ? parsed.searchParams.get("title") ?? undefined : undefined;
  } catch {
    return undefined;
  }
}

// Scrapbox のコードブロックは `code:` の後の名前の拡張子でハイライトの言語が決まり、拡張子だけでもよい。
// 言語名(highlight.js の名前)を拡張子にする。表にない言語名はそのまま使い、言語なしとプレーンテキストは code にする。
const scrapboxExtensions: Record<string, string> = {
  bash: "sh", csharp: "cs", javascript: "js", kotlin: "kt", markdown: "md", python: "py",
  ruby: "rb", rust: "rs", typescript: "ts", yaml: "yml",
};
const scrapboxCodeName = (lang: string | undefined) =>
  !lang || lang === "plaintext" ? "code" : scrapboxExtensions[lang] ?? lang;

export function toScrapbox(rows: Row[]): string {
  const out: string[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    if (i === 0) {
      out.push(row.text);
      continue;
    }
    const style = row.style ?? { kind: "text", depth: 0 };
    // Scrapbox の字下げは、行頭の空白の数で決まる。
    const indent = " ".repeat(style.depth);
    if (style.kind === "code") {
      const { lines, last } = codeLines(rows, i);
      i = last;
      out.push(`${indent}code:${scrapboxCodeName(style.lang)}`, ...lines.map(line => `${indent} ${line}`));
      // 次の行がコードと同じ深さの字下げだと、コードの続きになる。空行で区切る。
      if ((rows[i + 1]?.style?.depth ?? 0) > style.depth) out.push("");
      continue;
    }
    const inline = scrapboxInline(row);
    // 見出しは太字の大きさで表す(段階1が [*** ]、段階3が [* ])。
    if (style.kind === "heading") {
      if (row.text) out.push(`[${"*".repeat(4 - (style.level ?? 1))} ${inline}]`);
      continue;
    }
    // 字下げのない行の先頭が空白だと、Scrapbox では箇条書きになる。全角の空白にして字下げを保つ。
    let body = style.depth === 0 ? inline.replace(/^ +/, spaces => "　".repeat(spaces.length)) : inline;
    // 行頭が引用やブロックの記法に読まれないよう、全角の空白を足す。
    if (style.kind === "text" && /^(?:>|code:|table:)/.test(body)) body = "　" + body;
    out.push(`${indent}${numberText(style)}${style.kind === "quote" ? "> " : ""}${body}`);
  }
  return out.join("\n") + "\n";
}
