import { createStore } from "poetic";

export interface SettingsTab { name: string; label: string; id: string; controls: string; selected: boolean; tabIndex: number }

export const settingsTabs = [
  { name: "design", label: "エディター" },
  { name: "window", label: "ウィンドウ" },
  { name: "shortcuts", label: "キーボードショートカット" },
  { name: "proofreading", label: "校正" },
] as const;

export interface SettingsState {
  tab: string;
  /** ダイアログを開くたびに増える。各タブが入力欄や状態表示を戻す合図。 */
  session: number;
  tabs: SettingsTab[];
  designHidden: boolean;
  windowHidden: boolean;
  shortcutsHidden: boolean;
  proofreadingHidden: boolean;
}

export function settingsState(tab: string, session: number): SettingsState {
  return {
    tab, session,
    tabs: settingsTabs.map(item => ({ ...item, id: `settings-tab-${item.name}`, controls: `settings-panel-${item.name}`, selected: item.name === tab, tabIndex: item.name === tab ? 0 : -1 })),
    designHidden: tab !== "design", windowHidden: tab !== "window",
    shortcutsHidden: tab !== "shortcuts", proofreadingHidden: tab !== "proofreading",
  };
}

/** 設定ダイアログのタブの選択と、開いた回数。 */
export const settingsStore = createStore({
  initial: settingsState("design", 0),
  actions: {
    select: (state, tab: string) => settingsState(tab, state.session),
    set: (state, next: Partial<{ tab: string; session: number }>) => settingsState(next.tab ?? state.tab, next.session ?? state.session),
  },
});
