// 設定ダイアログのタブの表示状態を作る。Poetic にも DOM にも依存しない。
export interface SettingsTab { name: string; label: string; id: string; controls: string; selected: boolean; tabIndex: number }

export const settingsTabList = [
  { name: "design", label: "エディター" },
  { name: "window", label: "ウィンドウ" },
  { name: "shortcuts", label: "キーボードショートカット" },
  { name: "proofreading", label: "校正" },
  { name: "integrations", label: "外部連携" },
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
  integrationsHidden: boolean;
}

export function settingsState(tab: string, session: number): SettingsState {
  return {
    tab, session,
    tabs: settingsTabList.map(item => ({ ...item, id: `settings-tab-${item.name}`, controls: `settings-panel-${item.name}`, selected: item.name === tab, tabIndex: item.name === tab ? 0 : -1 })),
    designHidden: tab !== "design", windowHidden: tab !== "window",
    shortcutsHidden: tab !== "shortcuts", proofreadingHidden: tab !== "proofreading",
    integrationsHidden: tab !== "integrations",
  };
}
