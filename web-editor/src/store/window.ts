import { createStore } from "poetic";
import { initialWindowState, type WindowViewState } from "@/window-view.ts";

/** 設定の「ウィンドウ」タブの表示状態。スライダー・選択・チェックの値は入力欄が持ち、ここには入れない。 */
export const windowStore = createStore({
  initial: initialWindowState,
  actions: {
    sync: (state, next: Partial<WindowViewState>) => ({ ...state, ...next }),
  },
});
