import { createStore } from "poetic";

export interface DevMenuRow { key: string; label: string; kind: "item" | "rule" | "back" | "drill" }

/** 開発用モックのコンテキストメニュー。ネイティブメニューの代わりに、ブラウザ表示で出す。 */
export const devMenuStore = createStore({
  initial: { rows: [] as DevMenuRow[], open: false, left: 0, top: 0, placed: false },
  actions: {
    show: (state, { rows, left, top }: { rows: DevMenuRow[]; left: number; top: number }) => ({ ...state, rows, left, top, open: true, placed: false }),
    rows: (state, rows: DevMenuRow[]) => ({ ...state, rows, placed: false }),
    place: (state, { left, top }: { left: number; top: number }) => ({ ...state, left, top, placed: true }),
    hide: state => state.open ? { ...state, open: false } : state,
  },
});

/** 項目を選んだときの処理。関数なので状態には置かない。 */
export const devMenuHooks: { pick(key: string): void } = { pick: () => {} };
