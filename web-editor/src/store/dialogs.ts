import { createStore } from "poetic";

/** 開いている小型ダイアログ。関数(確定時の処理など)は dialog.ts が id で持ち、ここには表示する値だけを置く。 */
export interface DialogItem {
  id: number;
  kind: "message" | "link" | "ruby";
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  secondaryLabel: string;
  destructive: boolean;
  /** link: 表示する文字、ruby: 対象の文字。 */
  label: string;
  /** link: リンク先、ruby: 読み。 */
  value: string;
  editing: boolean;
}

export const dialogsStore = createStore({
  initial: { items: [] as DialogItem[], /** 設定画面など、ほかの枠が開いている間 true。 */ settingsOpen: false },
  actions: {
    add: (state, item: DialogItem) => ({ ...state, items: [...state.items, item] }),
    remove: (state, id: number) => ({ ...state, items: state.items.filter(item => item.id !== id) }),
    settings: (state, settingsOpen: boolean) => state.settingsOpen === settingsOpen ? state : { ...state, settingsOpen },
  },
});

/** モーダルが開いているか。キーボード操作や OS メニューの命令を止めるのに使う。 */
export const modalOpen = () => dialogsStore.get().items.length > 0 || dialogsStore.get().settingsOpen;
