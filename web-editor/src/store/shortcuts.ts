import { createStore } from "poetic";
import type { ShortcutsViewState } from "@/shortcut-view.ts";

/** 設定の「キーボードショートカット」タブの表示状態。録画の進行は shortcuts-settings.ts が持つ。 */
export const shortcutsStore = createStore({
  initial: { groups: [], resetDisabled: true } as ShortcutsViewState,
  actions: {
    sync: (_, next: ShortcutsViewState) => next,
  },
});
