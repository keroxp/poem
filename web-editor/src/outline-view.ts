import { MapMode, type ChangeDesc, type ChangeSet, type EditorState } from "@codemirror/state";
import type { ViewUpdate } from "@codemirror/view";
import { EditorView } from "@codemirror/view";
import { headingMoves, sectionRoots } from "./outline-drop.ts";
import type { outlineStore } from "./store/outline.ts";
import type { RowStyle } from "./note.ts";
import { lineStyle, modeOf, note, setMode, setNote } from "./note.ts";
import { moveSections } from "./outline.ts";

// level は見出しの段階。
interface Heading { from: number; text: string; level: number }

const itemLimit = 1000;

// どちらのモードでも、見出しの行(アウトラインのトピック)を一覧に出す。
const isHeading = (style: RowStyle, from: number, text: string) => from > 0 && Boolean(text.trim()) && style.kind === "heading";
const headingOf = (style: RowStyle, from: number, text: string): Heading =>
  ({ from, text: text.trim(), level: style.kind === "heading" ? style.level ?? 1 : 1 });

// 見出しの行(rows に載っている)を、本文の先頭から順に取り出す。先頭行はタイトルなので含めない。
export function collectHeadings(state: EditorState) {
  const headings: Heading[] = [];
  state.field(note).rows.between(0, state.doc.length, (from, _to, value) => {
    const { text } = state.doc.lineAt(from);
    if (isHeading(value.style, from, text)) headings.push(headingOf(value.style, from, text));
  });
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
    const style = lineStyle(rows, line.from);
    if (isHeading(style, line.from, line.text)) fresh.push(headingOf(style, line.from, line.text));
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
/** 道具の置き場(どのパネルにアウトラインがあるか)は、呼び出し側が渡す。 */
export interface OutlinePlacement { panel(): "left" | "right" | "bottom"; subscribe(listener: () => void): void }

/** 右クリックメニューを出す(ネイティブメニューは呼び出し側が持つ)。 */
export interface HeadingMenu { rename: boolean; up: boolean; down: boolean; promote: boolean; demote: boolean }

export function installOutlineView(editor: () => EditorView, store: Pick<typeof outlineStore, "actions" | "get">, placement: OutlinePlacement) {
  const actions = store.actions;
  const root = document.documentElement;
  // null は「数え直しが必要」。通常の編集では patchHeadings で更新する。
  let headings: Heading[] | null = null;
  let frame = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let shown: Heading[] | null = null;
  // 再描画を待つ間、押された行は表示時点の見出しを指す。
  let shownChanges: ChangeDesc | undefined;

  const openKeys: Record<"left" | "right" | "bottom", string> = { left: "sidebarOpen", right: "rightOpen", bottom: "bottomOpen" };
  // アウトラインが置かれているパネルが開いているときだけ描画する。
  const open = () => root.dataset[openKeys[placement.panel()]] === "true";

  function currentIndex() {
    const head = editor().state.selection.main.head;
    const items = headings!;
    let low = 0, high = items.length - 1, current = -1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if (items[middle]!.from <= head) { current = middle; low = middle + 1; } else high = middle - 1;
    }
    return current < itemLimit ? current : -1;
  }

  function render() {
    frame = 0;
    if (!open()) return;
    headings ??= collectHeadings(editor().state);
    const current = currentIndex();
    if (shown === headings) actions.select(current);
    else {
      shown = headings;
      shownChanges = undefined;
      actions.sync(headings.slice(0, itemLimit), current, modeOf(editor().state) === "prose");
    }
  }

  const schedule = () => { if (!frame) frame = requestAnimationFrame(render); };
  // DOM の更新は、本文の変更が続くあいだ少し待ってまとめる。
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(schedule, 200);
  };
  new MutationObserver(schedule).observe(root, { attributes: true, attributeFilter: ["data-sidebar-open", "data-right-open", "data-bottom-open"] });
  placement.subscribe(schedule);

  /** 一覧の見出し index の行頭の位置。一覧の表示後に本文が変わっていれば、その分ずらす。 */
  function positionOf(index: number) {
    const heading = shown?.[index];
    if (!heading) return null;
    return shownChanges ? shownChanges.mapPos(heading.from, 1, MapMode.TrackAfter) : heading.from;
  }

  /** 一覧の行の中で見出しの名前(本文)を直接書き換える。Enter か外へ出ると確定し、Escape でやめる。 */
  function startRename(index: number, initial: string) {
    actions.edit(index);
    requestAnimationFrame(() => {
      const input = document.querySelector<HTMLInputElement>(`.outline-list li[data-index="${index}"] input`);
      if (!input) { actions.edit(null); return; }
      input.value = initial;
      input.focus();
      input.select();
      let done = false;
      const finish = (accept: boolean) => {
        if (done) return;
        done = true;
        const value = input.value.replace(/\s*[\r\n]+\s*/g, " ").trim();
        input.remove();
        actions.edit(null);
        if (accept && value && value !== initial) rename(index, value);
        else editor().focus();
      };
      input.addEventListener("keydown", event => {
        event.stopPropagation();
        if (event.isComposing || (event.key !== "Enter" && event.key !== "Escape")) return;
        event.preventDefault();
        finish(event.key === "Enter");
      });
      input.addEventListener("click", event => event.stopPropagation());
      input.addEventListener("keyup", event => { event.stopPropagation(); if (event.key === " ") event.preventDefault(); });
      input.addEventListener("blur", () => finish(true));
    });
  }

  function rename(index: number, text: string) {
    const view = editor();
    const pos = positionOf(index);
    if (pos === null) return;
    const line = view.state.doc.lineAt(pos);
    if (!isHeading(lineStyle(view.state.field(note).rows, line.from), line.from, line.text)) return;
    view.dispatch({ changes: { from: line.from, to: line.to, insert: text } });
    clearTimeout(timer);
    render();
    view.focus();
  }

  return {
    refresh() {
      clearTimeout(timer);
      headings = shown = null;
      shownChanges = undefined;
      actions.sync([], -1);
      schedule();
    },
    jump(index: number) {
      const view = editor();
      const heading = shown?.[index];
      if (!heading) return;
      const pos = shownChanges ? shownChanges.mapPos(heading.from, 1, MapMode.TrackAfter) : heading.from;
      if (pos === null) return;
      const { from: at, text } = view.state.doc.lineAt(pos);
      if (!isHeading(lineStyle(view.state.field(note).rows, at), at, text)) return;
      view.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: "start", yMargin: 24 }) });
      view.focus();
    },
    /** 右クリックメニューに出す操作(できるものだけ true)。選んでいる見出しがあればそれらに、なければ index の見出しに対する操作。 */
    menuFor(index: number): HeadingMenu {
      const { rows, nestable, selection } = store.get();
      const targets = selection.includes(index) ? selection : [index];
      const moves = headingMoves(rows, nestable, targets);
      return { rename: sectionRoots(rows, targets).length === 1 && targets.length === 1, up: moves.up !== null, down: moves.down !== null, promote: moves.promote, demote: moves.demote };
    },
    /** 右クリックメニューの操作を行う。 */
    run(action: string, index: number) {
      const { rows, nestable, selection } = store.get();
      const row = rows[index];
      if (!row) return;
      const targets = selection.includes(index) ? selection : [index];
      const roots = sectionRoots(rows, targets);
      if (!roots.length) return;
      const rank = rows[roots[0]!]!.level ?? 1;
      const moves = headingMoves(rows, nestable, roots);
      if (action === "rename") { if (targets.length === 1) startRename(index, row.text); }
      else if (action === "up" && moves.up !== null) this.move(roots, moves.up, rank);
      else if (action === "down" && moves.down !== null) this.move(roots, moves.down, rank);
      else if (action === "promote" && moves.promote) this.move(roots, roots[0]!, rank - 1);
      else if (action === "demote" && moves.demote) this.move(roots, roots[0]!, rank + 1);
    },
    /** 一覧の見出し sources(複数なら選んだ節をまとめて)を、一覧の gap 番目の見出しの前(一覧の数なら末尾)へ、段階 level で移す。 */
    move(sources: readonly number[], gap: number, level: number) {
      const view = editor();
      const from = (index: number) => {
        const heading = shown?.[index];
        if (!heading) return null;
        return shownChanges ? shownChanges.mapPos(heading.from, 1, MapMode.TrackAfter) : heading.from;
      };
      const fresh = collectHeadings(view.state);
      const sourceIndexes = sources.flatMap(source => {
        const at = from(source);
        const found = at === null ? -1 : fresh.findIndex(heading => heading.from === at);
        return found < 0 ? [] : [found];
      });
      if (!sourceIndexes.length) return;
      // 一覧の末尾(または表示件数の上限)なら、本文の同じ番号の見出しの前へ。
      const b = gap < (shown?.length ?? 0) ? from(gap) : null;
      const gapIndex = b === null ? Math.min(gap, fresh.length) : fresh.findIndex(heading => heading.from === b);
      if (gapIndex < 0) return;
      if (!moveSections(view, fresh, sourceIndexes, gapIndex, level)) return;
      // 編集のたびの待ち(later)を待たず、移した結果をすぐ一覧に出す。
      clearTimeout(timer);
      render();
      view.focus();
    },
    update(update: ViewUpdate) {
      const visible = open();
      if (update.docChanged && shown?.length) {
        if (visible) shownChanges = shownChanges?.composeDesc(update.changes) ?? update.changes.desc;
        else shown = null;
      }
      // 文書の種類が変わったときも数え直す。
      const restored = update.transactions.some(tr => tr.effects.some(effect => effect.is(setNote) || effect.is(setMode)));
      if (restored) headings = null;
      else if (update.docChanged && headings && visible) headings = patchHeadings(headings, update.changes, update.state);
      else if (update.docChanged) headings = null;
      if (!visible) return;
      if (update.docChanged || restored) later();
      else if (update.selectionSet) schedule();
    },
  };
}
