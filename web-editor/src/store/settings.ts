import { createStore } from "poetic";
import { settingsState } from "@/settings-view.ts";

/** 設定ダイアログのタブの選択と、開いた回数。 */
export const settingsStore = createStore({
  initial: settingsState("design", 0),
  actions: {
    select: (state, tab: string) => settingsState(tab, state.session),
    set: (state, next: Partial<{ tab: string; session: number }>) => settingsState(next.tab ?? state.tab, next.session ?? state.session),
  },
});
