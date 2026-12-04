import type { ChangeSet, EditorState } from "@codemirror/state";
import type { ViewUpdate } from "@codemirror/view";
import { EditorView } from "@codemirror/view";
import type { RowStyle } from "./note.ts";
import { lineStyle, note, setNote } from "./note.ts";

interface Heading { from: number; text: string }

const itemLimit = 1000;

const isHeading = (style: RowStyle, from: number, text: string) => from > 0 && style.kind === "text" && style.depth === 0 && Boolean(text.trim());

// トピック(ルートの通常行)を、本文の先頭から順に取り出す。先頭行はタイトルなので含めない。
// 通常行は note の rows に載らないため、載っていない行として数える。
export function collectHeadings(state: EditorState) {
  const marked = new Set<number>();
  state.field(note).rows.between(0, state.doc.length, from => { marked.add(from); });
  const headings: Heading[] = [];
  let from = 0;
  for (const text of state.doc.iterLines()) {
    if (from > 0 && !marked.has(from) && text.trim()) headings.push({ from, text: text.trim() });
    from += text.length + 1;
  }
  return headings;
}

// 編集で変わった行とその前後だけを数え直し、ほかのトピックは位置をずらして引き継ぐ。
export function patchHeadings(headings: Heading[], changes: ChangeSet, state: EditorState) {
  const { doc } = state;
  let start = Infinity, end = -1;
  changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
    start = Math.min(start, fromB);
    end = Math.max(end, toB);
  });
  if (end < 0) return headings;
  start = doc.lineAt(Math.max(0, start - 1)).from;
  end = doc.lineAt(Math.min(doc.length, end + 1)).to;
  const kept: Heading[] = [];
  for (const heading of headings) {
    const from = changes.mapPos(heading.from, -1);
    if (from < start || from > end) kept.push(from === heading.from ? heading : { ...heading, from });
  }
  const { rows } = state.field(note);
  const fresh: Heading[] = [];
  for (let at = start; at <= end;) {
    const line = doc.lineAt(at);
    if (isHeading(lineStyle(rows, line.from), line.from, line.text)) fresh.push({ from: line.from, text: line.text.trim() });
    at = line.to + 1;
  }
  const merged: Heading[] = [];
  let a = 0, b = 0;
  while (a < kept.length || b < fresh.length) {
    if (b >= fresh.length || (a < kept.length && kept[a]!.from < fresh[b]!.from)) merged.push(kept[a++]!);
    else merged.push(fresh[b++]!);
  }
  return merged;
}

// current は操作中のエディタ。分割したペインを切り替えたら refresh を呼ぶ。
export function installOutlineView(editor: () => EditorView) {
  const root = document.documentElement;
  const list = document.querySelector<HTMLElement>(".outline-list")!;
  // null は「数え直しが必要」。通常の編集では patchHeadings で更新する。
  let headings: Heading[] | null = null;
  let frame = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let shownKey = "";

  const panel = document.querySelector<HTMLElement>(".outline-panel")!;
  const openKeys: Record<string, string> = { "desktop-sidebar": "sidebarOpen", "desktop-right-sidebar": "rightOpen", "desktop-bottom-panel": "bottomOpen" };
  // アウトラインが置かれているパネルが開いているときだけ描画する。
  const open = () => {
    const host = panel.closest(Object.keys(openKeys).map(name => "." + name).join(","));
    const key = host && Object.entries(openKeys).find(([name]) => host.classList.contains(name))?.[1];
    return key ? root.dataset[key] === "true" : false;
  };

  function mark() {
    const head = editor().state.selection.main.head;
    const items = headings!;
    let low = 0, high = items.length - 1, current = -1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if (items[middle]!.from <= head) { current = middle; low = middle + 1; } else high = middle - 1;
    }
    list.querySelector("[aria-current]")?.removeAttribute("aria-current");
    list.children[current]?.querySelector("button")?.setAttribute("aria-current", "true");
  }

  function render() {
    frame = 0;
    if (!open()) return;
    headings ??= collectHeadings(editor().state);
    const shown = headings.slice(0, itemLimit);
    // トピックの文字が変わらない編集では、ボタンを作り直さない。
    const key = shown.map(heading => heading.text).join("\n");
    if (key !== shownKey) {
      list.replaceChildren(...shown.map((heading, index) => {
        const item = document.createElement("li");
        const button = document.createElement("button");
        button.type = "button";
        button.className = "list-row";
        const label = document.createElement("span");
        label.className = "list-row-label";
        label.textContent = heading.text;
        button.append(label);
        button.title = heading.text;
        button.addEventListener("click", () => {
          const view = editor();
          const at = Math.min(headings?.[index]?.from ?? heading.from, view.state.doc.length);
          view.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: "start", yMargin: 24 }) });
          view.focus();
        });
        item.append(button);
        return item;
      }));
      shownKey = key;
    }
    mark();
  }

  const schedule = () => { if (!frame) frame = requestAnimationFrame(render); };
  // DOM の更新は、本文の変更が続くあいだ少し待ってまとめる。
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(schedule, 200);
  };
  new MutationObserver(schedule).observe(root, { attributes: true, attributeFilter: ["data-sidebar-open", "data-right-open", "data-bottom-open"] });
  new MutationObserver(schedule).observe(panel, { attributes: true, attributeFilter: ["data-panel"] });

  return {
    // 文書が変わったとき。
    // 文書が変わったら、トピックがなくても一覧を作り直す(空の文書へ切り替えたとき、前のトピックを残さない)。
    refresh() { headings = null; shownKey = "\0"; schedule(); },
    update(update: ViewUpdate) {
      const restored = update.transactions.some(tr => tr.effects.some(effect => effect.is(setNote)));
      if (restored) headings = null;
      else if (update.docChanged && headings && open()) headings = patchHeadings(headings, update.changes, update.state);
      else if (update.docChanged) headings = null;
      if (!open()) return;
      if (update.docChanged || restored) later();
      else if (update.selectionSet) schedule();
    },
  };
}
