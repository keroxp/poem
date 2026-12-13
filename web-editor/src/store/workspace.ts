import { createStore } from "poetic";
import type { SplitTree } from "@/split-tree.ts";
import { initialToolbar, type ToolbarState } from "./toolbar.ts";

export interface TabRow {
  id: string;
  title: string;
  selected: boolean;
  preview: boolean;
  /** ドロップの挿入線。タブの前か後ろ。 */
  drop: "" | "before" | "after";
  dragging: boolean;
  /** ドラッグ画像を撮るあいだだけ不透明にする。 */
  dragImage: boolean;
}

/** 1つのペインの表示に必要な値。エディタ本体(EditorView)は workspace.ts が持ち、ここには置かない。 */
export interface PaneState {
  id: string;
  tabs: TabRow[];
  empty: boolean;
  active: boolean;
  edgeTop: boolean;
  cornerStart: boolean;
  cornerEnd: boolean;
  /** 別のペインからのタブのドロップを受けられる状態。 */
  dropTarget: boolean;
  newNoteTitle: string;
  splitDown: boolean;
  splitRightTitle: string;
  splitDownTitle: string;
  toolbar: ToolbarState;
}

export const initialPane = (id: string): PaneState => ({
  id, tabs: [], empty: true, active: false, edgeTop: false, cornerStart: false, cornerEnd: false, dropTarget: false,
  newNoteTitle: "新規メモ", splitDown: false, splitRightTitle: "エディタを右に分割", splitDownTitle: "エディタを下に分割",
  toolbar: initialToolbar,
});

export interface WorkspaceState {
  tree: SplitTree<string>;
  panes: Record<string, PaneState>;
  /** 文字装飾バーを出すか(デスクトップ版)。 */
  toolbar: boolean;
  tabDragging: boolean;
}

export const workspaceStore = createStore({
  initial: { tree: { group: "" }, panes: {}, toolbar: false, tabDragging: false } as WorkspaceState,
  actions: {
    tree: (state, tree: SplitTree<string>) => ({ ...state, tree }),
    /** 追加・更新(PaneState の一部)と、取り除く(null)をまとめて行う。 */
    patch: (state, changes: Record<string, Partial<PaneState> | null>) => {
      const panes = { ...state.panes };
      let changed = false;
      for (const [id, change] of Object.entries(changes)) {
        if (change === null) {
          if (id in panes) { delete panes[id]; changed = true; }
          continue;
        }
        const current = panes[id] ?? initialPane(id);
        // 値が変わらない更新は、状態を作り直さない(描き直しを起こさない)。
        if (id in panes && (Object.keys(change) as (keyof PaneState)[]).every(key => change[key] === current[key])) continue;
        panes[id] = { ...current, ...change };
        changed = true;
      }
      return changed ? { ...state, panes } : state;
    },
    toolbar: (state, toolbar: boolean) => state.toolbar === toolbar ? state : { ...state, toolbar },
    tabDragging: (state, tabDragging: boolean) => state.tabDragging === tabDragging ? state : { ...state, tabDragging },
  },
});

/** ペインのスタンザが、操作を workspace.ts へ渡すための口。関数なので状態には置かず、workspace.ts が入れ替える。 */
export const workspaceHooks = {
  /** ペインの本文の置き場ができた。EditorView の要素をここへ入れる。 */
  attach(_pane: string, _host: HTMLElement) {},
  activate(_pane: string) {},
  tabClick(_pane: string, _id: string) {},
  tabPin(_pane: string, _id: string) {},
  tabClose(_pane: string, _id: string) {},
  newNote(_pane: string) {},
  split(_pane: string, _down: boolean) {},
  /** 分割ボタンの上にいるか(over)と、⌥を押しているか。 */
  splitHover(_pane: string, _down: boolean, _over: boolean) {},
  /** ドラッグとドロップ。side は、タブの右半分なら true。 */
  dragStart(_pane: string, _id: string, _event: DragEvent) {},
  dragOverTab(_pane: string, _id: string, _after: boolean, _event: DragEvent) {},
  dropTab(_pane: string, _id: string, _after: boolean, _event: DragEvent) {},
  dragOverBar(_pane: string, _event: DragEvent) {},
  dropBar(_pane: string, _event: DragEvent) {},
  dragOverPane(_pane: string, _event: DragEvent) {},
  dragLeavePane(_pane: string, _event: DragEvent) {},
  dropPane(_pane: string, _event: DragEvent) {},
  /** 境界線のドラッグの開始・終了(終了で保存)、移動、比率の直接指定。path は分割木の位置。 */
  dividerDrag(_path: string, _on: boolean) {},
  dividerMove(_path: string, _x: number, _y: number) {},
  dividerSet(_path: string, _ratio: number) {},
  /** エディタ部全体の位置(ドラッグの比率計算用)。Workspace スタンザが接続時に入れる。 */
  hostRect: () => new DOMRect(),
};
