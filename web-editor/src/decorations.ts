import type { EditorState, Range } from "@codemirror/state";
import type { DecorationSet, ViewUpdate } from "@codemirror/view";
import { Decoration, ViewPlugin, WidgetType } from "@codemirror/view";
import type { EditorView } from "@codemirror/view";
import { codeLanguages, highlightCode } from "./code-highlight.ts";
import { automaticLinks, linkAddress } from "./inline.ts";
import type { Mark, RowStyle } from "./note.ts";
import { lineStyle, marks, note } from "./note.ts";
import { setCodeLanguage } from "./outline.ts";

// 行が空のとき、その行に出す。行のクラスの中に置くので文字の大きさはその行と同じになる。
class LinePlaceholder extends WidgetType {
  text: string;

  constructor(text: string) {
    super();
    this.text = text;
  }

  eq(other: WidgetType) {
    return other instanceof LinePlaceholder && this.text === other.text;
  }

  toDOM() {
    const span = document.createElement("span");
    span.className = "cm-placeholder";
    span.setAttribute("aria-hidden", "true");
    span.textContent = this.text;
    return span;
  }

  ignoreEvent() {
    return true;
  }
}

const title = Decoration.line({ class: "note-title" });
const titlePlaceholder = Decoration.widget({ widget: new LinePlaceholder("タイトルを入力"), side: 1 });
// 文章モードの見出し(行の種類 heading)。段階ごとに大きさを変える。
const headingLevel = [1, 2, 3].map(level => Decoration.line({ class: `note-heading note-h${level}` }));
const inlineClasses: Partial<Record<Mark, string>> = {
  bold: "note-strong",
  italic: "note-emphasis",
  underline: "note-underline",
  strike: "note-strike",
  code: "note-inline-code",
  emphasis: "note-dots",
};
const inlineStyles: Partial<Record<Mark, Decoration>> = Object.fromEntries(Object.entries(inlineClasses).map(([mark, className]) =>
  [mark, Decoration.mark({ class: className })]));

// 親文字を <ruby> で囲み、その末尾に <rt> のウィジェットを置く。
class RubyText extends WidgetType {
  reading: string;

  constructor(reading: string) {
    super();
    this.reading = reading;
  }

  eq(other: WidgetType) {
    return other instanceof RubyText && this.reading === other.reading;
  }

  toDOM() {
    const rt = document.createElement("rt");
    rt.textContent = this.reading;
    return rt;
  }

  // 行末でカーソルが <rt> の小さな矩形に合わせて縮まないよう、親文字の末尾の文字から座標を求める。
  coordsAt(dom: HTMLElement) {
    const ruby = dom.parentElement;
    if (!ruby) return null;
    const walker = document.createTreeWalker(ruby, NodeFilter.SHOW_TEXT);
    let last: Text | null = null;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!dom.contains(node) && node.textContent) last = node as Text;
    }
    if (!last) return null;
    const range = document.createRange();
    range.setStart(last, last.length - 1);
    range.setEnd(last, last.length);
    const rects = range.getClientRects();
    const rect = rects[rects.length - 1];
    if (!rect) return null;
    return { left: rect.right, right: rect.right, top: rect.top, bottom: rect.bottom };
  }

  ignoreEvent() {
    return true;
  }
}

const rubyBase = Decoration.mark({ tagName: "ruby", class: "note-ruby", inclusiveEnd: true });

function linkStyle(address: string) {
  // 相対パスを href にすると、開発サーバーやアプリ内の別の場所へ遷移してしまう。
  if (!linkAddress(address)) {
    return Decoration.mark({ tagName: "a", class: "note-link", attributes: { title: address } });
  }
  return Decoration.mark({
    tagName: "a",
    class: "note-link",
    attributes: { href: address, target: "_blank", rel: "noopener noreferrer", draggable: "false" },
  });
}

const icon = (paths: string) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const copyIcons = {
  copy: icon('<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>'),
  done: icon('<path d="M20 6 9 17l-5-5"/>'),
  failed: icon('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'),
};

// コードブロックの言語を選ぶセレクト。選んだ言語はブロックの全部の行に付ける。
function languageSelect(view: EditorView, lang: string) {
  const select = document.createElement("select");
  select.className = "block-language";
  select.setAttribute("aria-label", "コードの言語");
  select.title = "コードの言語";
  const options = [{ id: "", label: "言語なし" }, ...codeLanguages];
  // ファイルに書かれた、セレクトにない言語名も選べるように残す。
  if (lang && !codeLanguages.some(language => language.id === lang)) options.push({ id: lang, label: lang });
  for (const { id, label } of options) select.append(new Option(label, id, false, id === lang));
  select.addEventListener("change", () => {
    setCodeLanguage(view, view.state.doc.lineAt(view.posAtDOM(select)).number, select.value);
    view.focus();
  });
  return select;
}

class BlockTools extends WidgetType {
  kind: string;
  lang: string;

  constructor(kind: string, lang: string) {
    super();
    this.kind = kind;
    this.lang = lang;
  }

  eq(other: WidgetType) {
    return other instanceof BlockTools && other.kind === this.kind && other.lang === this.lang;
  }

  toDOM(view: EditorView) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "block-copy";
    button.setAttribute("aria-label", "ブロックをコピー");
    button.title = "ブロックをコピー";
    button.innerHTML = copyIcons.copy;
    button.addEventListener("mousedown", event => event.preventDefault());
    button.addEventListener("click", async () => {
      const { state } = view;
      const first = state.doc.lineAt(view.posAtDOM(button));
      const { rows } = state.field(note);
      const style = lineStyle(rows, first.from);
      let end = first.to;
      for (let n = first.number + 1; n <= state.doc.lines; n++) {
        const line = state.doc.line(n);
        if (!sameBlock(style, lineStyle(rows, line.from))) break;
        end = line.to;
      }
      try {
        await navigator.clipboard.writeText(state.doc.sliceString(first.from, end));
        button.innerHTML = copyIcons.done;
        button.title = "コピーしました";
      } catch {
        button.innerHTML = copyIcons.failed;
        button.title = "コピーできませんでした";
      }
      setTimeout(() => { button.innerHTML = copyIcons.copy; button.title = "ブロックをコピー"; }, 1300);
    });
    // ボタン自体は行の右端に絶対配置される。CodeMirrorは行頭の位置をウィジェットの
    // DOMで測るため、行頭に幅ゼロの目印を置き、カーソルが右端に描かれないようにする。
    const anchor = document.createElement("span");
    anchor.className = "block-copy-anchor";
    const tools = document.createElement("span");
    tools.className = "block-actions";
    if (this.kind === "code") tools.append(languageSelect(view, this.lang));
    tools.append(button);
    anchor.append(tools);
    return anchor;
  }
}

const blockTools = (style: RowStyle) =>
  Decoration.widget({ widget: new BlockTools(style.kind, style.kind === "code" ? style.lang ?? "" : ""), side: -1 });

// これより長いコードブロックは、行番号でそろえたこの行数ごとの区切りに分けてハイライトする。
// ブロック全体を毎回ハイライトすると、長いブロックではスクロールや入力のたびに時間がかかる。
// 区切りをまたぐ複数行の構文(コメントや文字列)は、区切りの後ろで色がずれることがある。
const highlightChunk = 400;

// number 行を含むコードブロック(長いときはその区切り)をハイライトし、表示範囲 [from, to) にかかる部分の装飾を加える。
// ハイライトした最後の行を返す。
function highlightBlock(decorations: Range<Decoration>[], state: EditorState, rows: Parameters<typeof lineStyle>[0], number: number, from: number, to: number) {
  const { doc } = state;
  const style = lineStyle(rows, doc.line(number).from);
  const inBlock = (n: number) => n >= 2 && n <= doc.lines && sameBlock(style, lineStyle(rows, doc.line(n).from));
  let first = number, last = number;
  while (number - first <= highlightChunk && inBlock(first - 1)) first--;
  while (last - number <= highlightChunk && inBlock(last + 1)) last++;
  if (last - first + 1 > highlightChunk) {
    const chunk = number - (number % highlightChunk);
    first = Math.max(first, chunk);
    last = Math.min(last, chunk + highlightChunk - 1);
  }
  const start = doc.line(first).from, end = doc.line(last).to;
  // 言語はブロックの先頭行のもの(保存とセレクトに合わせる)。長いブロックでは区切りの先頭行のものを使う。
  const lang = lineStyle(rows, start).lang;
  for (const range of highlightCode(doc.sliceString(start, end), lang)) {
    const a = Math.max(from, start + range.from), b = Math.min(to, start + range.to);
    if (a < b) decorations.push(Decoration.mark({ class: range.className }).range(a, b));
  }
  return last;
}

function sameBlock(style: RowStyle, other: RowStyle) {
  return style.kind === other.kind && style.depth === other.depth;
}

function decorateRow(decorations: Range<Decoration>[], state: EditorState, line: { number: number; from: number; length: number }, rows: Parameters<typeof lineStyle>[0], style: RowStyle) {
  if (line.number === 1) {
    decorations.push(title.range(line.from));
    if (!line.length) decorations.push(titlePlaceholder.range(line.from));
  } else if (style.kind === "heading") {
    decorations.push(headingLevel[Math.min(Math.max(style.level ?? 1, 1), 3) - 1]!.range(line.from));
  } else if (style.kind !== "text") {
    const before = line.number > 2 && sameBlock(style, lineStyle(rows, state.doc.line(line.number - 1).from));
    const after = line.number < state.doc.lines && sameBlock(style, lineStyle(rows, state.doc.line(line.number + 1).from));
    decorations.push(Decoration.line({
      class: `note-block note-${style.kind}${before ? "" : " note-block-start"}${after ? "" : " note-block-end"}`,
      attributes: { style: `--depth: ${style.depth}` },
    }).range(line.from));
    if (!before) decorations.push(blockTools(style).range(line.from));
  } else if (style.depth) {
    const marker = style.number === undefined ? ["•", "◦", "▪"][Math.min(style.depth - 1, 2)] : `${style.number}.`;
    decorations.push(Decoration.line({
      class: "note-list",
      attributes: { "data-marker": marker, style: `--depth: ${style.depth}; --marker-width: ${Math.max(1.15, marker.length * 0.62)}em` },
    }).range(line.from));
  }
  // ルートの通常行は、どちらのモードでも段落として表示する。トピックは見出しの行で表す。
}

function viewportDecorations(view: EditorView) {
  const decorations: Range<Decoration>[] = [];
  const { state } = view;
  const { doc } = state;
  const { rows, inline } = state.field(note);
  let lastLine = 0;
  // 表示範囲が空でもタイトル行の装飾は必ず付ける。
  if (!view.visibleRanges.some(range => range.from <= doc.line(1).to)) {
    decorations.push(title.range(0));
    if (!doc.line(1).length) decorations.push(titlePlaceholder.range(0));
  }
  for (const range of view.visibleRanges) {
    // ハイライト済みのコードブロックの最後の行。
    let highlighted = 0;
    for (let line = doc.lineAt(range.from); line.from <= range.to; line = doc.line(line.number + 1)) {
      const style = lineStyle(rows, line.from);
      if (line.number > lastLine) {
        decorateRow(decorations, state, line, rows, style);
        lastLine = line.number;
      }

      const from = Math.max(line.from, range.from), to = Math.min(line.to, range.to);
      if (line.number > 1 && style.kind === "code" && line.number > highlighted) {
        highlighted = highlightBlock(decorations, state, rows, line.number, range.from, range.to);
      }
      if (line.number > 1 && from < to) {
        // コード行は保存形式が装飾を持たないので、装飾を描画しない。
        for (const mark of style.kind === "code" ? [] : marks) {
          inline[mark].between(from, to, (start, end, span) => {
            if ((mark === "link" && !span.value) || (mark === "ruby" && !span.value)) return;
            const startInView = Math.max(start, from), endInView = Math.min(end, to);
            if (startInView >= endInView) return;
            if (mark === "ruby") {
              decorations.push(rubyBase.range(startInView, endInView));
              // 範囲の末尾が表示範囲に入っているときだけ読みを置く。
              if (end === endInView) decorations.push(Decoration.widget({ widget: new RubyText(String(span.value)), side: -1 }).range(end));
              return;
            }
            const decoration = mark === "link" ? linkStyle(String(span.value)) : inlineStyles[mark];
            if (!decoration) return;
            decorations.push(decoration.range(startInView, endInView));
          });
        }
        if (style.kind !== "code") {
          for (const link of automaticLinks(state, line, from, to)) {
            const start = Math.max(from, link.from), end = Math.min(to, link.to);
            if (start < end) decorations.push(linkStyle(link.value).range(start, end));
          }
        }
      }
      if (line.number === doc.lines) break;
    }
  }
  return Decoration.set(decorations, true);
}

export const noteDecorations = ViewPlugin.fromClass(class {
  decorations: DecorationSet;

  constructor(view: EditorView) {
    this.decorations = viewportDecorations(view);
  }

  update(update: ViewUpdate) {
    const before = update.startState.field(note);
    const after = update.state.field(note);
    if (update.docChanged || update.viewportChanged || before.rows !== after.rows || before.inline !== after.inline) {
      this.decorations = viewportDecorations(update.view);
    }
  }
}, { decorations: plugin => plugin.decorations });

export function handleLinkClick(event: MouseEvent, openInternal: (title: string | null) => void) {
  const anchor = (event.target as Element | null)?.closest?.("a.note-link");
  if (!anchor) return false;
  const url = linkAddress(anchor.getAttribute("href") ?? "");
  if (!url) return true;
  if (!event.metaKey && !event.ctrlKey) return true;
  if (url.protocol === "poem:") openInternal(url.searchParams.get("title"));
  else window.open(url.href, "_blank", "noopener,noreferrer");
  return true;
}
