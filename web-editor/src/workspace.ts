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
import { clampRatio, leavesOf, mapTree, removeLeaf, reviveTree, serializeTree, splitLeaf } from "./split-tree.ts";
import { addTab, neighbourTab, receiveTab, removeTab, reorderTab, tabAt } from "./tabs.ts";
import { initialPane, workspaceHooks, workspaceStore, type TabRow } from "./store/workspace.ts";
import { reuseRows } from "./workspace-panes.ts";
import { layoutOf, splitAt, withRatio } from "./workspace-layout.ts";

export type SplitDirection = "right" | "down";
type Tree = SplitTree<string>;
interface Saved { state: EditorState; scroll: StateEffect<unknown> }

export interface Group {
  readonly id: string;
  readonly view: EditorView;
  /** 表示中の文書。開いていないときは "empty"。 */
  doc: string;
  tabs: string[];
  /** プレビュー中のタブ(tabs のうち最大1つ)。次のプレビューで差し替わり、編集やダブルクリックで固定される。 */
  preview?: string | undefined;
  /** タブで開いているが表示していない文書の、このペインでの状態(選択範囲・スクロール)。 */
  saved: Map<string, Saved>;
}

/** タブの表示と操作を文書一覧(library.ts)や一時文書(external-docs.ts)に任せるための口。 */
export interface TabSource {
  title(id: string): string;
  exists(id: string): boolean;
  /** タブをクリックしたときなどに、文書を読み込んでペインに表示する。 */
  open(group: Group, id: string, focus: boolean): void;
  /** どのペインのタブにも残っていない文書になったとき。 */
  closed(id: string): void;
  newNote(): void;
  /** 一時タブ(再起動時に復元しない外部ファイルなど)か。 */
  temporary?(id: string): boolean;
  /** 未保存の変更があるか(タブの未保存マーク用)。 */
  dirty?(id: string): boolean;
  /** タブのツールチップ文字列(フルパスなど)。 */
  tooltip?(id: string): string | undefined;
  /** 最後のタブを閉じる前の確認(未保存確認など)。false を返すと閉じない。 */
  canClose?(id: string): Promise<boolean> | boolean;
}

interface Options {
  extensions: Extension[];
  /** 正本がまだない文書を、読み込み元を指定せずに開いたときの内容。 */
  rows(id: string): Row[];
  /** そのときの文書の種類。既定は outline。 */
  mode?: NoteMode;
  /** ペインごとの文字装飾バーを出すか(デスクトップ版)。 */
  toolbar?: boolean;
  splitTitle(direction: SplitDirection): string;
}

/** 読み込んだ文書の内容。 */
export interface NoteContent { rows: Row[]; mode: NoteMode }

export const emptyDoc = "empty";
const storageKey = "poem-editor-layout";

export function createWorkspace({ extensions, rows, mode: initialMode = "outline", splitTitle, toolbar = false }: Options) {
  const models = new Map<string, EditorState>();
  const closingTabs = new Set<string>();
  const activeListeners = new Set<(change: "pane" | "document") => void>();
  const documentListeners = new Set<() => void>();
  const groups = new Map<string, Group>();
  // 本文の置き場(スタンザの島)が用意できたペイン。用意できるまで、フォーカスなどは待たせる。
  const hosts = new Map<string, HTMLElement>();
  const waiting = new Map<string, (() => void)[]>();
  let nextGroup = 0;
  const modelListeners = new Set<(id: string, state: EditorState, tr: Transaction) => void>();
  let source: TabSource | undefined;
  let active: Group;
  const tree = () => workspaceStore.get().tree;
  const setTree = (next: Tree) => workspaceStore.actions.tree(next);

  function dispose(group: Group) {
    group.view.destroy();
    groups.delete(group.id);
    hosts.delete(group.id);
    waiting.delete(group.id);
    workspaceStore.actions.patch({ [group.id]: null });
  }

  const leaves = (): Group[] => leavesOf(tree()).map(id => groups.get(id)!).filter(Boolean);
  // 本文の置き場ができてから行う。すでにできていれば、すぐ行う。
  function whenAttached(group: Group, run: () => void) {
    if (hosts.has(group.id)) run();
    else waiting.set(group.id, [...(waiting.get(group.id) ?? []), run]);
  }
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

  function createGroup(): Group {
    const id = `pane-${++nextGroup}`;
    const group: Group = {
      id, doc: emptyDoc, tabs: [], saved: new Map(),
      view: new EditorView({
        state: editorState(ensureModel(emptyDoc), extensions),
        dispatchTransactions: (trs, view) => dispatch(group, trs, view),
      }),
    };
    groups.set(id, group);
    group.view.contentDOM.inert = true;
    workspaceStore.actions.patch({ [id]: { ...initialPane(id), newNoteTitle: `新規メモ（${formatKey("Mod-n")}）`, ...splitTitles() } });
    return group;
  }

  function splitTitles() {
    return {
      splitRightTitle: `${splitTitle("right")}。⌥クリックで下に分割`,
      splitDownTitle: splitTitle("down"),
    };
  }

  // 分割ボタンは、⌥(Alt)を押している間だけ「下に分割」になる。ボタンの上にいるペインだけ追う。
  let hoveredSplit: string | undefined;
  workspaceHooks.splitHover = (pane, down, over) => {
    hoveredSplit = over ? pane : hoveredSplit === pane ? undefined : hoveredSplit;
    workspaceStore.actions.patch({ [pane]: { splitDown: over && down, ...splitTitles() } });
  };
  for (const type of ["keydown", "keyup"] as const) {
    window.addEventListener(type, event => {
      if (hoveredSplit && groups.has(hoveredSplit)) workspaceStore.actions.patch({ [hoveredSplit]: { splitDown: event.altKey } });
    });
  }

  function setActive(group: Group) {
    if (active === group) return;
    const previous = active?.doc;
    const before = active;
    active = group;
    workspaceStore.actions.patch({ ...(before && groups.has(before.id) ? { [before.id]: { active: false } } : {}), [group.id]: { active: true } });
    notifyActive("pane", previous);
  }

  // ---- タブ ----

  const visibleTabs = (group: Group) => source ? group.tabs.filter(id => source!.exists(id)) : [];

  // ドラッグ中の状態と、挿入線・ドロップ先の印。表示は PaneState の tabs / dropTarget に写す。
  const tabMime = "application/x-poem-tab";
  let dragging: { group: Group; id: string } | undefined;
  let dragImage: { group: Group; id: string } | undefined;
  let dropMark: { group: Group; id: string; side: "before" | "after" } | undefined;
  let dropTarget: Group | undefined;

  const tabRows = (group: Group): TabRow[] => visibleTabs(group).map(id => {
    const title = source!.title(id);
    return {
      id, title, tooltip: source!.tooltip?.(id) ?? title,
      selected: group.doc === id, preview: group.preview === id,
      dirty: Boolean(source!.dirty?.(id)), external: Boolean(source!.temporary?.(id)),
      drop: dropMark && dropMark.group === group && dropMark.id === id ? dropMark.side : "",
      dragging: !!dragging && dragging.group === group && dragging.id === id && !dragImage,
      dragImage: !!dragImage && dragImage.group === group && dragImage.id === id,
    };
  });

  /** ペインのタブ・空かどうか・ドロップ先の印を、表示の状態へ写す。 */
  function renderTabs(group: Group) {
    if (!groups.has(group.id)) return;
    const tabs = reuseRows(workspaceStore.get().panes[group.id]?.tabs ?? [], tabRows(group)) as TabRow[];
    workspaceStore.actions.patch({
      [group.id]: { tabs, empty: group.doc === emptyDoc, dropTarget: dropTarget === group },
    });
  }
  const renderAllTabs = () => { for (const group of leaves()) renderTabs(group); };

  // ---- タブの並べ替え・移動(ドラッグ&ドロップ。ペインをまたいでもよい) ----

  // このワークスペースのタブのドラッグか。サイドバーの文書やテキスト、Finder のファイルのドラッグは対象外。
  const isTabDrag = (event: DragEvent) => !!dragging && !!event.dataTransfer?.types.includes(tabMime);

  // 挿入線とペインの枠だけを消す。ドラッグ中の状態(dragging・CodeMirror の無効化)は endDrag で終える。
  function clearDropMarks() {
    if (!dropMark && !dropTarget) return;
    const touched = new Set([dropMark?.group, dropTarget].filter((group): group is Group => !!group));
    dropMark = undefined;
    dropTarget = undefined;
    for (const group of touched) renderTabs(group);
  }

  // ドロップ後は元のタブが作り直されて dragend が届かないことがあるので、ドロップのたびにここで終わらせる。
  function endDrag() {
    const was = dragging;
    dragging = undefined;
    dragImage = undefined;
    workspaceStore.actions.tabDragging(false);
    clearDropMarks();
    if (was && groups.has(was.group.id)) renderTabs(was.group);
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

  const paneOf = (pane: string) => groups.get(pane);

  workspaceHooks.dragStart = (pane, id, event) => {
    const group = paneOf(pane);
    if (!group) return;
    dragging = { group, id };
    // ドラッグ画像はこの直後に撮られる。背景のないタブでも透けないよう、撮るあいだだけ不透明にし、薄くするのはそのあと。
    dragImage = { group, id };
    renderTabs(group);
    setTimeout(() => {
      dragImage = undefined;
      if (dragging?.id !== id || dragging.group !== group) return;
      renderTabs(group);
      // ドラッグ中は CodeMirror にイベントを渡さない(挿入やスクロールを起こさせず、ペイン側のドロップだけを働かせる)。
      workspaceStore.actions.tabDragging(true);
    });
    event.dataTransfer!.effectAllowed = "move";
    // text/plain にすると、落とした先の CodeMirror が本文として挿入してしまう。独自の型にする。
    event.dataTransfer!.setData(tabMime, id);
  };
  workspaceHooks.dragOverTab = (pane, id, after, event) => {
    const group = paneOf(pane);
    if (!group || !isTabDrag(event)) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer!.dropEffect = "move";
    clearDropMarks();
    if (dragging!.id !== id) {
      dropMark = { group, id, side: after ? "after" : "before" };
      renderTabs(group);
    }
  };
  workspaceHooks.dropTab = (pane, id, after, event) => {
    const group = paneOf(pane);
    if (!group || !isTabDrag(event)) return;
    event.preventDefault();
    event.stopPropagation();
    const drag = dragging!;
    endDrag();
    moveTab(drag.group, group, drag.id, id, after);
  };
  // ヘッダーの空いたところ(最後のタブの右)に落とすと末尾に入る。ホバー中は最後のタブの右端に挿入線を出す。
  workspaceHooks.dragOverBar = (pane, event) => {
    const group = paneOf(pane);
    if (!group || !isTabDrag(event)) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer!.dropEffect = "move";
    clearDropMarks();
    const last = visibleTabs(group).at(-1);
    if (last && !(dragging!.group === group && dragging!.id === last)) {
      dropMark = { group, id: last, side: "after" };
      renderTabs(group);
    }
  };
  workspaceHooks.dropBar = (pane, event) => {
    const group = paneOf(pane);
    if (!group || !isTabDrag(event)) return;
    event.preventDefault();
    event.stopPropagation();
    const drag = dragging!;
    endDrag();
    moveTab(drag.group, group, drag.id);
  };
  // 別のペインのエディタ部に落とすと、そのペインにタブを移す(自分のペインでは何もしない)。
  const accepts = (group: Group, event: DragEvent) => isTabDrag(event) && dragging!.group !== group;
  workspaceHooks.dragOverPane = (pane, event) => {
    const group = paneOf(pane);
    if (!group) return;
    clearDropMarks();
    if (!accepts(group, event)) return;
    event.preventDefault();
    event.dataTransfer!.dropEffect = "move";
    dropTarget = group;
    renderTabs(group);
  };
  // 子要素へ移ったときも届くが、続く dragover で印は付け直される。
  workspaceHooks.dragLeavePane = pane => {
    const group = paneOf(pane);
    if (group && dropTarget === group) {
      dropTarget = undefined;
      renderTabs(group);
    }
  };
  workspaceHooks.dropPane = (pane, event) => {
    const group = paneOf(pane);
    if (!group || !accepts(group, event)) return;
    event.preventDefault();
    const drag = dragging!;
    endDrag();
    moveTab(drag.group, group, drag.id);
  };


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
    renderTabs(group);
    save();
  }

  function finishCloseTab(group: Group, id: string) {
    if (!leaves().includes(group) || !group.tabs.includes(id)) return;
    leave(group, id);
    save();
    if (!isOpen(id)) {
      if (source?.temporary?.(id)) models.delete(id);
      source?.closed(id);
    }
  }

  // 文書一覧の × は全ペインが対象。キャンセル時はどのタブも閉じない。
  function closeTab(group: Group | null, id: string) {
    const opened = leaves().filter(pane => pane.tabs.includes(id));
    if (!opened.length || (group && !opened.includes(group))) return;
    const finish = () => {
      for (const pane of group ? [group] : opened) finishCloseTab(pane, id);
    };
    if ((!group || opened.length === 1) && source?.canClose) {
      if (closingTabs.has(id)) return;
      const decision = source.canClose(id);
      if (decision instanceof Promise) {
        closingTabs.add(id);
        decision.then(ok => {
          closingTabs.delete(id);
          if (ok) finish();
        }).catch(() => { closingTabs.delete(id); });
        return;
      }
      if (!decision) return;
    }
    finish();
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
    setTree(splitLeaf(tree(), from.id, group.id, direction));
    renderTabs(group);
    setActive(group);
    // 本文の置き場ができてから、スクロールとフォーカスを戻す。
    whenAttached(group, () => {
      group.view.dispatch({ effects: scroll });
      group.view.focus();
    });
    save();
    return true;
  }

  function closeGroup(group: Group) {
    const all = leaves();
    if (all.length < 2 || !all.includes(group)) return;
    const index = all.indexOf(group);
    setTree(removeLeaf(tree(), group.id));
    const remaining = leaves().filter(other => other !== group);
    // 閉じるペインにフォーカスがあった(またはどこにもなかった)ときだけ、残るペインへ移す。
    let focusNext: Group | undefined;
    if (active === group) {
      focusNext = remaining[Math.min(index, remaining.length - 1)]!;
      setActive(focusNext);
      if (!(document.activeElement === document.body || group.view.hasFocus)) focusNext = undefined;
    }
    dispose(group);
    focusNext?.view.focus();
    for (const id of group.tabs) if (!isOpen(id)) source?.closed(id);
  }

  // ---- 境界線 ----

  // ドラッグ中の位置は、エディタ部全体に対する割合から、その境界が分ける領域に対する比率に直す。
  let draggingDivider: string | undefined;
  workspaceHooks.dividerDrag = (path, on) => {
    if (on) draggingDivider = path;
    else if (draggingDivider === path) {
      draggingDivider = undefined;
      save();
    }
  };
  workspaceHooks.dividerMove = (path, x, y) => {
    const node = splitAt(tree(), path);
    const area = layoutOf(tree()).dividers.find(item => item.path === path)?.box;
    if (!node || !area) return;
    const host = workspaceHooks.hostRect();
    // box は全体に対する割合(0〜100)。ポインタ位置をその領域の中の比率にする。
    const ratio = node.direction === "row"
      ? ((x - host.left) / host.width * 100 - area.x) / area.w
      : ((y - host.top) / host.height * 100 - area.y) / area.h;
    setTree(withRatio(tree(), path, clampRatio(ratio)));
  };
  workspaceHooks.dividerSet = (path, ratio) => {
    setTree(withRatio(tree(), path, clampRatio(ratio)));
    save();
  };

  // ---- 保存と復元 ----

  let restoring = false;
  function save() {
    if (restoring || !source) return;
    const saved = serializeTree(tree(), id => {
      const group = groups.get(id)!;
      // 一時タブ(外部 Markdown など)は再起動後に復元しない。
      const tabs = group.tabs.filter(tab => !source!.temporary?.(tab));
      return {
        tabs,
        doc: tabs.includes(group.doc) ? group.doc : tabs[0],
        preview: group.preview && tabs.includes(group.preview) ? group.preview : undefined,
      };
    });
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
      setTree(mapTree(shape, leaf => revive(leaf).id));
      const revived = leaves();
      setActive(revived[Number(saved.active)] ?? revived[0]!);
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
  setTree({ group: firstGroup.id });
  workspaceStore.actions.toolbar(toolbar);
  setActive(firstGroup);

  // ペインのスタンザから届く操作。
  workspaceHooks.attach = (pane, host) => {
    const group = groups.get(pane);
    if (!group) return;
    hosts.set(pane, host);
    host.append(group.view.dom);
    group.view.requestMeasure();
    for (const run of waiting.get(pane) ?? []) run();
    waiting.delete(pane);
  };
  workspaceHooks.activate = pane => { const group = groups.get(pane); if (group) setActive(group); };
  workspaceHooks.tabClick = (pane, id) => {
    const group = groups.get(pane);
    if (!group) return;
    setActive(group);
    source?.open(group, id, true);
  };
  workspaceHooks.tabPin = (pane, id) => { const group = groups.get(pane); if (group) pin(group, id); };
  workspaceHooks.tabClose = (pane, id) => { const group = groups.get(pane); if (group) closeTab(group, id); };
  workspaceHooks.openExternal = id => {
    const group = active.tabs.includes(id) ? active : leaves().find(pane => pane.tabs.includes(id));
    if (group) workspaceHooks.tabClick(group.id, id);
  };
  workspaceHooks.closeExternal = id => { if (source?.temporary?.(id)) closeTab(null, id); };
  workspaceHooks.newNote = pane => {
    const group = groups.get(pane);
    if (!group) return;
    setActive(group);
    source?.newNote();
  };
  // クリックで右に分割し、⌥(Alt)を押しながらのクリックで下に分割する。
  workspaceHooks.split = (pane, down) => { const group = groups.get(pane); if (group) split(down ? "down" : "right", group); };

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
    refreshTabs: renderAllTabs,
    updateTabTitle(id: string, label: string) {
      void label;
      for (const group of leaves()) if (group.tabs.includes(id)) renderTabs(group);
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
