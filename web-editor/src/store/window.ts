import { createStore } from "poetic";
import { initialWindowState, type WindowViewState } from "@/window-view.ts";

/** 設定の「ウィンドウ」タブの表示状態。スライダー・選択・チェックの値は入力欄が持ち、ここには入れない。 */
export const windowStore = createStore({
  initial: initialWindowState,
  actions: {
    sync: (state, next: Partial<WindowViewState>) => ({ ...state, ...next }),
    drag: (state, payload: { draggingId: string | null; dropTarget: string | null; dropAfter: boolean }) => {
      let changed = false;
      const items = state.items.map(item => {
        const dragging = payload.draggingId === item.id;
        const drop: "before" | "after" | null = payload.dropTarget === item.id && payload.draggingId !== item.id
          ? (payload.dropAfter ? "after" : "before")
          : null;
        if (item.dragging === dragging && item.drop === drop) return item;
        changed = true;
        return { ...item, dragging, drop };
      });
      return changed ? { ...state, items } : state;
    },
  },
});
