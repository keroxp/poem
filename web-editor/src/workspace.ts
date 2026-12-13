// エディタ部の分割。ペイン(グループ)は二分木で右・下に分割でき、それぞれが自分のタブとエディタを持つ。
// 同じ文書を複数のペインで開いたときの同期は doc-sync.ts を参照。
import { redo, undo } from "@codemirror/commands";
import type { EditorState, Extension, StateCommand, StateEffect, Transaction } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { formatKey } from "./keybindings.ts";
import { createModel, editorState, mirrorSpec, modeTransaction, needsSync, record, runOnModel } from "./doc-sync.ts";
import type { NoteMode, Row } from "./note.ts";
import { modeOf } from "./note.ts";
import type { RevivedLeaf, SplitTree } from "./split-tree.ts";
import { clampRatio, edgesOf, leavesOf, mapTree, removeLeaf, reviveTree, serializeTree, splitLeaf } from "./split-tree.ts";
import { addTab, neighbourTab, receiveTab, removeTab, reorderTab, tabAt } from "./tabs.ts";

export type SplitDirection = "right" | "down";
type Tree = SplitTree<Group>;
interface Saved { state: EditorState; scroll: StateEffect<unknown> }

export interface Group {
  readonly view: EditorView;
  readonly element: HTMLElement;
  readonly header: HTMLElement;
  readonly tabBar: HTMLElement;
  /** 表示中の文書。開いていないときは "empty"。 */
  doc: string;
  tabs: string[];
  /** プレビュー中のタブ(tabs のうち最大1つ)。次のプレビューで差し替わり、編集やダブルクリックで固定される。 */
  preview?: string | undefined;
  /** タブで開いているが表示していない文書の、このペインでの状態(選択範囲・スクロール)。 */
  saved: Map<string, Saved>;
}

/** タブの表示と操作を文書一覧(library.ts)に任せるための口。 */
export interface TabSource {
  title(id: string): string;
  exists(id: string): boolean;
  /** タブをクリックしたときなどに、文書を読み込んでペインに表示する。 */
  open(group: Group, id: string, focus: boolean): void;
  /** どのペインのタブにも残っていない文書になったとき。 */
  closed(id: string): void;
  newNote(): void;
}

interface Options {
  root: HTMLElement;
  extensions: Extension[];
  /** 正本がまだない文書を、読み込み元を指定せずに開いたときの内容。 */
  rows(id: string): Row[];
  /** そのときの文書の種類。既定は outline。 */
  mode?: NoteMode;
  /** ペインごとの文字装飾バー。見出し(タブ)と本文のあいだに置く。 */
  toolbar?(group: Group, signal: AbortSignal): HTMLElement;
  splitTitle(direction: SplitDirection): string;
}

/** 読み込んだ文書の内容。 */
export interface NoteContent { rows: Row[]; mode: NoteMode }

export const emptyDoc = "empty";
const storageKey = "poem-editor-layout";
const icon = (paths: string) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const plusIcon = icon('<path d="M12 5v14"/><path d="M5 12h14"/>');
const splitRightIcon = icon('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M12 3v18"/>');
const splitDownIcon = icon('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 12h18"/>');

export function createWorkspace({ root, extensions, rows, mode: initialMode = "outline", splitTitle, toolbar }: Options) {
  const models = new Map<string, EditorState>();
  const activeListeners = new Set<(change: "pane" | "document") => void>();
  const documentListeners = new Set<() => void>();
  type TabElements = { tab: HTMLElement; title: HTMLButtonElement };
  const tabElements = new WeakMap<Group, Map<string, TabElements>>();
  const modelListeners = new Set<(id: string, state: EditorState, tr: Transaction) => void>();
  let source: TabSource | undefined;
  let tree: Tree;
  let active: Group;
  const disposers = new WeakMap<Group, () => void>();

  function dispose(group: Group) {
    disposers.get(group)?.();
    group.view.destroy();
    group.element.remove();
  }

  const leaves = (node: Tree = tree): Group[] => leavesOf(node);
  // 同じ文書でもペインごとに選択範囲・校正結果が異なる。一覧と保存表示は文書 ID だけに依存する。
  function notifyActive(change: "pane" | "document", previous: string | undefined) {
    for (const listener of activeListeners) listener(change);
    if (previous !== active.doc) for (const listener of documentListeners) listener();
  }

  function ensureModel(id: string, initial?: NoteContent) {
    let model = models.get(id);
    if (!model) models.set(id, model = initial ? createModel(initial.rows, initial.mode) : createModel(rows(id), initialMode));
    return model;
  }

  // 文書の種類を切り替える。正本と、同じ文書を開いているすべてのペイン(表示していないタブも)へ写す。
  function setMode(id: string, mode: NoteMode) {
    const model = models.get(id);
    if (!model || id === emptyDoc || modeOf(model) === mode) return false;
    const tr = modeTransaction(model, mode);
    commit(id, tr.state, tr);
    return true;
  }

  // 正本を更新し、同じ文書を開いているほかのエディタ(表示していないタブの状態も含む)へ写す。
  // select を指定したペインには、取引の選択範囲も反映する(取り消し・やり直し)。
  function commit(id: string, state: EditorState, tr: Transaction, exclude?: Group, select?: Group) {
    models.set(id, state);
    for (const group of leaves()) {
      if (group.doc === id && group !== exclude) {
        const spec = mirrorSpec(tr, group.view.state);
        group.view.dispatch(group === select && tr.selection ? { ...spec, selection: tr.selection, scrollIntoView: true } : spec);
      }
      const saved = group.saved.get(id);
      if (saved) saved.state = saved.state.update(mirrorSpec(tr, saved.state)).state;
    }
    if (tr.docChanged) for (const group of leaves()) if (group.preview === id) pin(group, id);
    for (const listener of modelListeners) listener(id, state, tr);
  }

  function dispatch(group: Group, trs: readonly Transaction[], view: EditorView) {
    view.update(trs);
    for (const tr of trs) {
      const model = models.get(group.doc);
      if (model && needsSync(tr)) commit(group.doc, record(model, tr), tr, group);
    }
  }

  function runHistory(view: EditorView, command: StateCommand) {
    const group = leaves().find(candidate => candidate.view === view);
    const model = group && models.get(group.doc);
    if (!group || !model || group.doc === emptyDoc) return false;
    const tr = runOnModel(model, command);
    if (!tr) return false;
    commit(group.doc, tr.state, tr, undefined, group);
    return true;
  }

  function button(className: string, label: string, html: string) {
    const element = document.createElement("button");
    element.type = "button";
    element.className = className;
    element.setAttribute("aria-label", label);
    element.title = label;
    element.innerHTML = html;
    return element;
  }

  function createGroup(): Group {
    const element = document.createElement("section");
    element.className = "editor-group";
    const header = document.createElement("div");
    header.className = "editor-group-header";
    const tabBar = document.createElement("div");
    tabBar.className = "desktop-tabs";
    tabBar.setAttribute("role", "tablist");
    tabBar.setAttribute("aria-label", "開いている文書");
    tabBar.hidden = true;
    const add = button("topbar-button bar-button", "新規メモ", plusIcon);
    add.dataset.newNote = "";
    add.title = `新規メモ（${formatKey("Mod-n")}）`;
    const splitButton = button("topbar-button bar-button editor-split-button", "エディタを右に分割", splitRightIcon);
    header.append(tabBar, add, splitButton);
    const body = document.createElement("div");
    body.className = "editor-group-body";
    element.append(header, body);
    const group: Group = {
      element, header, tabBar, doc: emptyDoc, tabs: [], saved: new Map(),
      view: new EditorView({
        parent: body,
        state: editorState(ensureModel(emptyDoc), extensions),
        dispatchTransactions: (trs, view) => dispatch(group, trs, view),
      }),
    };
    group.view.contentDOM.inert = true;
    enableTabBarDrop(group);
    enableEditorDrop(group);
    add.addEventListener("click", () => { setActive(group); source?.newNote(); });
    // クリックで右に分割し、⌥(Alt)を押しながらのクリックで下に分割する。
    splitButton.addEventListener("click", event => split(event.altKey ? "down" : "right", group));
    const updateSplitButton = (event: KeyboardEvent | MouseEvent) => {
      const down = event.altKey;
      const label = down ? "エディタを下に分割" : "エディタを右に分割";
      if (splitButton.getAttribute("aria-label") === label && splitButton.title) return;
      splitButton.setAttribute("aria-label", label);
      splitButton.title = `${splitTitle(down ? "down" : "right")}。${down ? "" : "⌥クリックで下に分割"}`.replace(/。$/, "");
      splitButton.innerHTML = down ? splitDownIcon : splitRightIcon;
    };
    splitButton.addEventListener("pointerenter", updateSplitButton);
    splitButton.addEventListener("pointermove", updateSplitButton);
    const abort = new AbortController();
    disposers.set(group, () => abort.abort());
    for (const type of ["keydown", "keyup"] as const) {
      window.addEventListener(type, event => { if (splitButton.matches(":hover")) updateSplitButton(event); }, { signal: abort.signal });
    }
    element.dataset.empty = "true";
    if (toolbar) element.insertBefore(toolbar(group, abort.signal), body);
    element.addEventListener("focusin", () => setActive(group));
    element.addEventListener("pointerdown", () => setActive(group), true);
    return group;
  }

  function setActive(group: Group) {
    if (active === group) return;
    const previous = active?.doc;
    active?.element.classList.remove("active");
    active = group;
    group.element.classList.add("active");
    notifyActive("pane", previous);
  }

  // ---- タブ ----

  const visibleTabs = (group: Group) => source ? group.tabs.filter(id => source!.exists(id)) : [];

  function renderTabs(group: Group) {
    const tabs = visibleTabs(group);
    const elements = new Map<string, TabElements>();
    tabElements.set(group, elements);
    group.tabBar.hidden = !tabs.length;
    group.tabBar.replaceChildren(...tabs.map(id => {
      const tab = document.createElement("div");
      tab.className = "desktop-tab";
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-selected", String(group.doc === id));
      tab.dataset.preview = String(group.preview === id);
      const title = document.createElement("button");
      title.type = "button";
      title.className = "desktop-tab-title";
      title.textContent = source!.title(id);
      elements.set(id, { tab, title });
      title.addEventListener("click", () => {
        setActive(group);
        source?.open(group, id, true);
      });
      tab.addEventListener("dblclick", () => pin(group, id));
      const close = button("desktop-tab-close bar-button", "タブを閉じる", plusIcon);
      close.addEventListener("click", () => closeTab(group, id));
      tab.addEventListener("auxclick", event => { if (event.button === 1) closeTab(group, id); });
      enableTabDrag(tab, group, id);
      tab.append(title, close);
      return tab;
    }));
  }

  // ---- タブの並べ替え・移動(ドラッグ&ドロップ。ペインをまたいでもよい) ----

  const tabMime = "application/x-poem-tab";
  let dragging: { group: Group; id: string } | undefined;

  // このワークスペースのタブのドラッグか。サイドバーの文書やテキスト、Finder のファイルのドラッグは対象外。
  const isTabDrag = (event: DragEvent) => !!dragging && !!event.dataTransfer?.types.includes(tabMime);

  // ポインタがタブの左右どちらの半分にあるかで、挿入位置(そのタブの前か後)を決める。
  const dropSide = (tab: HTMLElement, event: DragEvent) => {
    const rect = tab.getBoundingClientRect();
    const end = event.clientX > rect.left + rect.width / 2;
    return getComputedStyle(tab).direction === "rtl" ? !end : end;
  };

  // 挿入線とペインの枠だけを消す。ドラッグ中の状態(dragging・CodeMirror の無効化)は endDrag で終える。
  function clearDropMarks() {
    for (const group of leaves()) {
      delete group.element.dataset.dropTarget;
      for (const tab of group.tabBar.children) delete (tab as HTMLElement).dataset.drop;
    }
  }

  // ドロップ後は元のタブが作り直されて dragend が届かないことがあるので、ドロップのたびにここで終わらせる。
  function endDrag() {
    dragging = undefined;
    delete root.dataset.tabDragging;
    clearDropMarks();
    for (const group of leaves()) for (const tab of group.tabBar.children) delete (tab as HTMLElement).dataset.dragging;
  }

  // ほかの場所(サイドバーなど)に出たら挿入線を消す。受け付けないところへ落としても、ここで終わらせる。
  document.addEventListener("dragover", event => { if (isTabDrag(event)) clearDropMarks(); });
  document.addEventListener("dragleave", event => { if (dragging && !event.relatedTarget) clearDropMarks(); });
  document.addEventListener("drop", () => setTimeout(endDrag), true);
  document.addEventListener("dragend", () => endDrag());

  // タブ id を to ペインの target の前(after なら後ろ)へ動かす。target を省略すると末尾(別のペインにすでにあれば、その位置のまま)。
  // 別のペインから動かすときは、元のペインのタブを閉じて to ペインで開く。
  // プレビューのタブは to のプレビューを置き換え(位置を指定したらその位置へ)、固定タブはそのまま挿入する。
  function moveTab(from: Group, to: Group, id: string, target?: string, after = false) {
    if (!leaves().includes(from) || !leaves().includes(to) || !from.tabs.includes(id) || id === target) return;
    if (from === to) {
      const tabs = reorderTab(to.tabs, id, target, after);
      if (!tabs) return;
      to.tabs = tabs;
      renderTabs(to);
      save();
      return;
    }
    const change = receiveTab(to, id, from.preview === id, target, after);
    if (!change) return;
    const old = change.evicted;
    if (old) to.saved.delete(old);
    // 選択範囲とスクロールを引き継ぐ。
    const state = from.doc === id ? { state: from.view.state, scroll: from.view.scrollSnapshot() } : from.saved.get(id);
    if (state && to.doc !== id && !to.saved.has(id)) to.saved.set(id, state);
    to.tabs = change.tabs;
    to.preview = change.preview;
    leave(from, id);
    setActive(to);
    open(to, id, true);
    renderTabs(to);
    if (old && !isOpen(old)) source?.closed(old);
    save();
  }

  function enableTabDrag(tab: HTMLElement, group: Group, id: string) {
    tab.draggable = true;
    tab.addEventListener("dragstart", event => {
      dragging = { group, id };
      // ドラッグ画像はこの直後に撮られる。背景のないタブでも透けないよう、撮るあいだだけ不透明にし、薄くするのはそのあと。
      tab.dataset.dragImage = "true";
      setTimeout(() => {
        delete tab.dataset.dragImage;
        if (dragging?.id !== id || dragging.group !== group) return;
        tab.dataset.dragging = "true";
        // ドラッグ中は CodeMirror にイベントを渡さない(挿入やスクロールを起こさせず、ペイン側のドロップだけを働かせる)。
        root.dataset.tabDragging = "true";
      });
      event.dataTransfer!.effectAllowed = "move";
      // text/plain にすると、落とした先の CodeMirror が本文として挿入してしまう。独自の型にする。
      event.dataTransfer!.setData(tabMime, id);
    });
    tab.addEventListener("dragover", event => {
      if (!isTabDrag(event)) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer!.dropEffect = "move";
      clearDropMarks();
      if (dragging!.id !== id) tab.dataset.drop = dropSide(tab, event) ? "after" : "before";
    });
    tab.addEventListener("drop", event => {
      if (!isTabDrag(event)) return;
      event.preventDefault();
      event.stopPropagation();
      const drag = dragging!;
      const side = dropSide(tab, event);
      endDrag();
      moveTab(drag.group, group, drag.id, id, side);
    });
  }

  // ヘッダーの空いたところ(最後のタブの右)に落とすと末尾に入る。ホバー中は最後のタブの右端に挿入線を出す。
  function enableTabBarDrop(group: Group) {
    group.header.addEventListener("dragover", event => {
      if (!isTabDrag(event)) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer!.dropEffect = "move";
      clearDropMarks();
      const last = group.tabBar.lastElementChild as HTMLElement | null;
      if (last && !(dragging!.group === group && dragging!.id === visibleTabs(group).at(-1))) last.dataset.drop = "after";
    });
    group.header.addEventListener("drop", event => {
      if (!isTabDrag(event)) return;
      event.preventDefault();
      event.stopPropagation();
      const drag = dragging!;
      endDrag();
      moveTab(drag.group, group, drag.id);
    });
  }

  // 別のペインのエディタ部に落とすと、そのペインにタブを移す(自分のペインでは何もしない)。
  function enableEditorDrop(group: Group) {
    const accepts = (event: DragEvent) => isTabDrag(event) && dragging!.group !== group;
    group.element.addEventListener("dragover", event => {
      clearDropMarks();
      if (!accepts(event)) return;
      event.preventDefault();
      event.dataTransfer!.dropEffect = "move";
      group.element.dataset.dropTarget = "true";
    });
    group.element.addEventListener("dragleave", event => {
      if (!group.element.contains(event.relatedTarget as Node | null)) delete group.element.dataset.dropTarget;
    });
    group.element.addEventListener("drop", event => {
      if (!accepts(event)) return;
      event.preventDefault();
      const drag = dragging!;
      endDrag();
      moveTab(drag.group, group, drag.id);
    });
  }

  const renderAllTabs = () => { for (const group of leaves()) renderTabs(group); };

  // タブに残っているか。タブを閉じたあと、隣の文書の読み込み中は表示が残るが、開いているとは数えない。
  const isOpen = (id: string) => leaves().some(group => group.tabs.includes(id));

  // ペインから文書を外したあと、隣のタブを表示する。タブがなくなったら、ほかにペインがあれば閉じる。
  function leave(group: Group, id: string) {
    const showing = group.doc === id;
    const next = showing ? neighbourTab(group.tabs, visibleTabs(group), id) : undefined;
    ({ tabs: group.tabs, preview: group.preview } = removeTab(group, id));
    group.saved.delete(id);
    if (showing) {
      if (next) open(group, next, false);
      else if (leaves().length > 1) closeGroup(group);
      else show(group, emptyDoc);
    }
    renderTabs(group);
    return next;
  }

  // プレビューを固定タブにする。
  function pin(group: Group, id: string) {
    if (group.preview !== id) return;
    group.preview = undefined;
    const tab = tabElements.get(group)?.get(id)?.tab;
    if (tab) tab.dataset.preview = "false";
    save();
  }

  function closeTab(group: Group, id: string) {
    if (!group.tabs.includes(id)) return;
    leave(group, id);
    save();
    if (!isOpen(id)) source?.closed(id);
  }

  function open(group: Group, id: string, focus: boolean) {
    if (source) source.open(group, id, focus);
    else {
      show(group, id);
      if (focus) group.view.focus();
    }
  }

  // ---- 表示 ----

  // mode: "preview" ならプレビューで開く。"pin" なら固定にする。省略時は、すでにタブにあればプレビューの状態を変えない。
  function show(group: Group, id: string, initial?: NoteContent, mode?: "preview" | "pin") {
    if (!leaves().includes(group)) return;
    const previous = group.doc;
    if (previous !== id) {
      const view = group.view;
      if (group.doc !== emptyDoc && (!source || group.tabs.includes(group.doc))) {
        group.saved.set(group.doc, { state: view.state, scroll: view.scrollSnapshot() });
      }
      const model = ensureModel(id, initial);
      const saved = group.saved.get(id);
      group.saved.delete(id);
      group.doc = id;
      view.setState(saved?.state ?? editorState(model, extensions));
      // 新規タブは先頭から始める。以前のタブのスクロール位置を引き継がない。
      view.scrollDOM.scrollTop = 0;
      view.dispatch({ effects: saved ? saved.scroll : view.scrollSnapshot() });
    }
    group.view.contentDOM.inert = id === emptyDoc;
    group.element.dataset.empty = String(id === emptyDoc);
    if (source && id !== emptyDoc) {
      // プレビューで開くときは、既存のプレビューを同じ位置で差し替える。
      const change = addTab(group, id, mode);
      if (change.evicted) group.saved.delete(change.evicted);
      group.tabs = change.tabs;
      group.preview = change.preview;
    }
    renderTabs(group);
    save();
    if (group === active && previous !== id) notifyActive("document", previous);
  }

  // ---- 分割 ----

  function split(direction: SplitDirection, from = active) {
    // 起動直後(一覧の読み込み前)など、入力できない状態のペインは分割しない。
    if (from.doc === emptyDoc || !models.has(from.doc) || from.view.contentDOM.inert) return false;
    const scroll = from.view.scrollSnapshot();
    const group = createGroup();
    group.doc = from.doc;
    group.tabs = source ? [from.doc] : [];
    group.view.setState(editorState(models.get(from.doc)!, extensions, from.view.state.selection));
    group.view.contentDOM.inert = false;
    group.element.dataset.empty = "false";
    tree = splitLeaf(tree, from, group, direction);
    layout();
    renderTabs(group);
    group.view.dispatch({ effects: scroll });
    setActive(group);
    group.view.focus();
    save();
    return true;
  }

  function closeGroup(group: Group) {
    const all = leaves();
    if (all.length < 2 || !all.includes(group)) return;
    const index = all.indexOf(group);
    tree = removeLeaf(tree, group);
    const remaining = leaves();
    // フォーカスの判定は要素を付け替える前に行い、focus() は layout() の後で呼ぶ。
    // 先に focus() すると、layout() の replaceChildren で要素が外れてフォーカスが body に落ちる。
    let focusNext: Group | undefined;
    if (active === group) {
      focusNext = remaining[Math.min(index, remaining.length - 1)]!;
      setActive(focusNext);
      if (!(document.activeElement === document.body || group.element.contains(document.activeElement))) focusNext = undefined;
    }
    dispose(group);
    layout();
    focusNext?.view.focus();
    for (const id of group.tabs) if (!isOpen(id)) source?.closed(id);
  }

  // 木の形に合わせてペインを並べ直す。要素を付け替えるとスクロール位置が失われるので、保存して戻す。
  function layout() {
    const groups = leaves();
    const scrolls = groups.map(group => [group, group.view.scrollSnapshot()] as const);
    root.replaceChildren(build(tree, "1 1 0"));
    root.dataset.split = String(groups.length > 1);
    // エディタ部の上端に接するペインは、見出しを最上段の帯に置く。左上・右上の角のペインは、
    // サイドバーを閉じたとき、固定された開閉ボタンの分だけ見出しを空ける(desktop.css)。
    for (const [group, edges] of edgesOf(tree)) {
      const { classList } = group.element;
      classList.toggle("edge-top", edges.top);
      classList.toggle("corner-start", edges.start);
      classList.toggle("corner-end", edges.end);
    }
    for (const [group, scroll] of scrolls) group.view.dispatch({ effects: scroll });
  }

  function build(node: Tree, flex: string): HTMLElement {
    if ("group" in node) {
      node.group.element.style.flex = flex;
      return node.group.element;
    }
    const box = document.createElement("div");
    box.className = "editor-split";
    box.dataset.direction = node.direction;
    box.style.flex = flex;
    const flexes = () => [`${node.ratio} 1 0`, `${1 - node.ratio} 1 0`] as const;
    const [first, second] = node.children.map((child, index) => build(child, flexes()[index]!));
    const divider = document.createElement("div");
    divider.className = "editor-divider";
    divider.setAttribute("role", "separator");
    divider.setAttribute("aria-orientation", node.direction === "row" ? "vertical" : "horizontal");
    divider.setAttribute("aria-label", "ペインの境界");
    divider.tabIndex = 0;
    divider.title = "ドラッグで大きさを変更（ダブルクリックで均等にする）";
    const apply = (ratio: number) => {
      node.ratio = clampRatio(ratio);
      [first!.style.flex, second!.style.flex] = flexes();
      divider.setAttribute("aria-valuenow", String(Math.round(node.ratio * 100)));
    };
    apply(node.ratio);
    divider.addEventListener("pointerdown", event => {
      event.preventDefault();
      divider.setPointerCapture(event.pointerId);
      divider.classList.add("dragging");
    });
    divider.addEventListener("pointermove", event => {
      if (!divider.hasPointerCapture(event.pointerId)) return;
      const box = divider.parentElement!.getBoundingClientRect();
      apply(node.direction === "row" ? (event.clientX - box.left) / box.width : (event.clientY - box.top) / box.height);
    });
    const release = () => {
      if (!divider.classList.contains("dragging")) return;
      divider.classList.remove("dragging");
      save();
    };
    divider.addEventListener("pointerup", release);
    divider.addEventListener("pointercancel", release);
    divider.addEventListener("lostpointercapture", release);
    divider.addEventListener("dblclick", () => { apply(0.5); save(); });
    divider.addEventListener("keydown", event => {
      const keys = node.direction === "row" ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
      const step = event.key === keys[0] ? -0.05 : event.key === keys[1] ? 0.05 : 0;
      if (!step) return;
      event.preventDefault();
      apply(node.ratio + step);
      save();
    });
    box.append(first!, divider, second!);
    return box;
  }

  // ---- 保存と復元 ----

  let restoring = false;
  function save() {
    if (restoring || !source) return;
    const saved = serializeTree(tree, group => ({
      tabs: group.tabs,
      doc: group.tabs.includes(group.doc) ? group.doc : undefined,
      preview: group.preview && group.tabs.includes(group.preview) ? group.preview : undefined,
    }));
    try {
      localStorage.setItem(storageKey, JSON.stringify({ tree: saved, active: leaves().indexOf(active) }));
    } catch {}
  }

  /** 保存したペインの並びとタブを戻す。各ペインで表示する文書を返す(読み込みは呼び出し側で行う)。 */
  function restore(exists: (id: string) => boolean): { group: Group; doc: string | undefined }[] | null {
    let saved: { tree?: unknown; active?: number } | null = null;
    try { saved = JSON.parse(localStorage.getItem(storageKey) ?? "null"); } catch {}
    if (!saved?.tree) return null;
    const first = active;
    const previous = leaves();
    const shape = reviveTree(saved.tree, exists);
    // タブが1つも残らなかったときは、いまのペインをそのまま使う。
    if (!shape) return [{ group: first, doc: undefined }];
    const targets = new Map<Group, string | undefined>();
    const revive = (leaf: RevivedLeaf) => {
      const group = createGroup();
      group.tabs = leaf.tabs;
      group.preview = leaf.preview;
      targets.set(group, leaf.doc);
      return group;
    };
    restoring = true;
    try {
      tree = mapTree(shape, revive);
      layout();
      const groups = leaves();
      setActive(groups[Number(saved.active)] ?? groups[0]!);
      for (const group of previous) dispose(group);
    } finally {
      restoring = false;
    }
    renderAllTabs();
    return [...targets].map(([group, doc]) => ({ group, doc }));
  }

  // 文書を削除したとき。開いているペインからタブを外し、正本も捨てる。
  function forget(id: string) {
    let next: string | undefined;
    for (const group of leaves()) {
      if (group.doc !== id && !group.tabs.includes(id)) continue;
      const replacement = leave(group, id);
      if (group === active) next = replacement;
    }
    models.delete(id);
    save();
    return next;
  }

  // 最初のペイン。
  const firstGroup = createGroup();
  tree = { group: firstGroup };
  layout();
  setActive(firstGroup);

  return {
    activeGroup: () => active,
    activeView: () => active.view,
    groups: () => leaves(),
    contains: (group: Group) => leaves().includes(group),
    hasModel: (id: string) => models.has(id),
    model: (id: string) => models.get(id),
    show,
    setMode,
    modeOf: (id: string) => { const model = models.get(id); return model ? modeOf(model) : "outline"; },
    pin,
    split,
    closeTab,
    // 操作中のペインの n 番目(1 始まり)のタブを選ぶ。0 は右端のタブ。
    selectTab(n: number) {
      const id = tabAt(visibleTabs(active), n);
      if (!id) return false;
      source?.open(active, id, true);
      active.view.focus();
      return true;
    },
    forget,
    isOpen,
    restore,
    viewsOf: (id: string) => leaves().filter(group => group.doc === id).map(group => group.view),
    undo: (view: EditorView) => runHistory(view, undo),
    redo: (view: EditorView) => runHistory(view, redo),
    enableTabs(tabSource: TabSource) { source = tabSource; renderAllTabs(); },
    updateTabTitle(id: string, label: string) {
      for (const group of leaves()) {
        const title = tabElements.get(group)?.get(id)?.title;
        if (title) title.textContent = label;
      }
    },
    refreshInert() { for (const group of leaves()) group.view.contentDOM.inert = group.doc === emptyDoc; },
    onActiveChange(listener: (change: "pane" | "document") => void) { activeListeners.add(listener); },
    onActiveDocumentChange(listener: () => void) { documentListeners.add(listener); },
    onModelChange(listener: (id: string, state: EditorState, tr: Transaction) => void) { modelListeners.add(listener); },
    // 設定画面などから、エディタ全体に対して行う操作。
    focus: () => active.view.focus(),
    requestMeasure() { for (const group of leaves()) group.view.requestMeasure(); },
    hasFocus: () => leaves().some(group => group.view.hasFocus),
    composing: () => leaves().some(group => group.view.compositionStarted),
  };
}

export type Workspace = ReturnType<typeof createWorkspace>;
