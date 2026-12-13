import { createStore } from "poetic";
import type { ShortcutsViewState } from "@/shortcut-view.ts";

export interface ShortcutsStoreState extends ShortcutsViewState {
  /** 描き直した後にフォーカスを戻すコマンド。n が変わるたびに、その行のキー欄が受ける。 */
  focus: { id: string; n: number };
}

/** 設定の「キーボードショートカット」タブの表示状態。録画の進行は ShortcutsPanel の defineState が持つ。 */
export const shortcutsStore = createStore({
  initial: { groups: [], resetDisabled: true, focus: { id: "", n: 0 } } as ShortcutsStoreState,
  actions: {
    sync: (state, next: ShortcutsViewState) => ({ ...state, ...next }),
    focus: (state, id: string) => ({ ...state, focus: { id, n: state.focus.n + 1 } }),
  },
});
