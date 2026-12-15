import type { UpdateStatus } from "@/types.ts";
import { createStore } from "poetic";
import type { Side, ToolName } from "@/tool-layout.ts";

/** サイドバーの開閉と、上部バーのボタンの表示。大きさ・保存は main.ts の installSidebarLayout が持つ。 */
export const panelsStore = createStore({
  initial: { update: { phase: "idle", version: "" } as UpdateStatus, desktop: false, left: true, right: false, bottom: false, leftTitle: "左サイドバーを開閉", rightTitle: "アウトラインを開閉", settingsTitle: "設定" },
  actions: {
    update: (state, update: UpdateStatus) => ({ ...state, update }),
    sync: (state, next: Partial<{ desktop: boolean; left: boolean; right: boolean; bottom: boolean; leftTitle: string; rightTitle: string; settingsTitle: string }>) =>
      (Object.keys(next) as (keyof typeof next)[]).some(key => next[key] !== state[key]) ? { ...state, ...next } : state,
  },
});

/** 画面の部品から、サイドバーの操作と測定を受ける口。installSidebarLayout・installTools が入れ替える。 */
export const panelsHooks = {
  toggle(_side: Side) {},
  resizeDown(_side: Side, _event: PointerEvent) {},
  resizeMove(_side: Side, _event: PointerEvent) {},
  resizeEnd(_side: Side) {},
  resizeReset(_side: Side) {},
  resizeKey(_side: Side, _event: KeyboardEvent) {},
  openSettings() {},
  update(_phase: UpdateStatus["phase"]) {},
  /** 一覧の余白の右クリック。library.ts が受ける。 */
  sidebarContextMenu(_event: MouseEvent) {},
  /** 各パネルの現在の寸法。パネルのスタンザが接続時に入れる。 */
  panelRect: {} as Partial<Record<Side, () => DOMRect>>,
  /** 各道具の現在の寸法。 */
  toolRect: {} as Partial<Record<ToolName, () => DOMRect>>,
};
