import type { EditorState, Range } from "@codemirror/state";
import type { DecorationSet, ViewUpdate } from "@codemirror/view";
import { Decoration, ViewPlugin, WidgetType } from "@codemirror/view";
import type { EditorView } from "@codemirror/view";
import { automaticLinks, linkAddress } from "./inline.ts";
import type { Mark, RowStyle } from "./note.ts";
import { lineStyle, marks, note } from "./note.ts";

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
const topicPlaceholder = Decoration.widget({ widget: new LinePlaceholder("トピックを入力"), side: 1 });
const heading = Decoration.line({ class: "note-heading" });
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

class BlockCopy extends WidgetType {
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
    anchor.append(button);
    return anchor;
  }
}

const copy = Decoration.widget({ widget: new BlockCopy(), side: -1 });

function sameBlock(style: RowStyle, other: RowStyle) {
  return style.kind === other.kind && style.depth === other.depth;
}

// トピックが1つもないときだけ、タイトルより後で最初に現れる階層も種類もない空の行を返す。トピックが書かれる場所として案内する。
// リストの直後の空行は、リストを抜けたときに入る区切りなので、ほかに空行があればそちらを優先する(キャレットは区切りの下に置かれる)。
export function firstEmptyTopic(state: EditorState, rows: Parameters<typeof lineStyle>[0]) {
  let empty = 0, separator = 0;
  for (let n = 2; n <= state.doc.lines; n++) {
    const line = state.doc.line(n);
    const style = lineStyle(rows, line.from);
    if (style.kind !== "text" || style.depth) continue;
    if (line.text.trim()) return 0;
    if (line.length) continue;
    const above = n > 2 ? lineStyle(rows, state.doc.line(n - 1).from) : undefined;
    if (above?.kind === "text" && above.depth) separator ||= n;
    else empty ||= n;
  }
  return empty || separator;
}

function decorateRow(decorations: Range<Decoration>[], state: EditorState, line: { number: number; from: number; length: number }, rows: Parameters<typeof lineStyle>[0], style: RowStyle, emptyTopic: number) {
  if (line.number === 1) {
    decorations.push(title.range(line.from));
    if (!line.length) decorations.push(titlePlaceholder.range(line.from));
  } else if (style.kind !== "text") {
    const before = line.number > 2 && sameBlock(style, lineStyle(rows, state.doc.line(line.number - 1).from));
    const after = line.number < state.doc.lines && sameBlock(style, lineStyle(rows, state.doc.line(line.number + 1).from));
    decorations.push(Decoration.line({
      class: `note-block note-${style.kind}${before ? "" : " note-block-start"}${after ? "" : " note-block-end"}`,
      attributes: { style: `--depth: ${style.depth}` },
    }).range(line.from));
    if (!before) decorations.push(copy.range(line.from));
  } else if (style.depth) {
    const marker = style.number === undefined ? ["•", "◦", "▪"][Math.min(style.depth - 1, 2)] : `${style.number}.`;
    decorations.push(Decoration.line({
      class: "note-list",
      attributes: { "data-marker": marker, style: `--depth: ${style.depth}; --marker-width: ${Math.max(1.15, marker.length * 0.62)}em` },
    }).range(line.from));
  } else if (line.length) {
    decorations.push(heading.range(line.from));
  } else if (line.number === emptyTopic) {
    decorations.push(heading.range(line.from), topicPlaceholder.range(line.from));
  }
}

function viewportDecorations(view: EditorView, emptyTopic: number) {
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
    for (let line = doc.lineAt(range.from); line.from <= range.to; line = doc.line(line.number + 1)) {
      const style = lineStyle(rows, line.from);
      if (line.number > lastLine) {
        decorateRow(decorations, state, line, rows, style, emptyTopic);
        lastLine = line.number;
      }

      const from = Math.max(line.from, range.from), to = Math.min(line.to, range.to);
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
  // 文書全体を調べるので、スクロールのたびではなく、文書か行の種類が変わったときだけ求める。
  emptyTopic: number;

  constructor(view: EditorView) {
    this.emptyTopic = firstEmptyTopic(view.state, view.state.field(note).rows);
    this.decorations = viewportDecorations(view, this.emptyTopic);
  }

  update(update: ViewUpdate) {
    const before = update.startState.field(note);
    const after = update.state.field(note);
    if (update.docChanged || before.rows !== after.rows) this.emptyTopic = firstEmptyTopic(update.state, after.rows);
    if (update.docChanged || update.viewportChanged || before.rows !== after.rows || before.inline !== after.inline) {
      this.decorations = viewportDecorations(update.view, this.emptyTopic);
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
