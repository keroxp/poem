import { createStore } from "poetic";

/** ボタンのツールチップに添えるショートカット。割り当てが変わるたびに main.ts が作り直す。 */
export interface Hints {
  newNote: string;
  closeTab: string;
  replaceToggle: string;
  findPrevious: string;
  findNext: string;
  replaceAll: string;
}

export const initialHints: Hints = {
  newNote: "新規メモ", closeTab: "タブを閉じる", replaceToggle: "置換を表示",
  findPrevious: "前の一致", findNext: "次の一致", replaceAll: "すべて置換",
};

export const hintsStore = createStore({
  initial: initialHints,
  actions: { sync: (_state, next: Hints) => next },
});
