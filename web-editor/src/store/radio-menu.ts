import { createStore } from "poetic";

export interface RadioMenuRow { key: string; label: string; checked: boolean }
export interface MenuAnchorBox { left: number; right: number; top: number; bottom: number; align: "start" | "end" }

/** ボタンの代わりに、位置・フォーカス・内側かの判定ができるもの。 */
export interface MenuAnchor {
  focus(): void;
  contains(other: any): boolean;
  getBoundingClientRect(): DOMRect;
}

/** 開いているラジオメニュー。メニューは同時に1つだけ開くので、ストアも1つで足りる。 */
export const radioMenuStore = createStore({
  initial: {
    rows: [] as RadioMenuRow[],
    open: false,
    anchor: null as MenuAnchorBox | null,
    /** 大きさを測って位置を決めるまでは false。決まるまで見せない。 */
    placed: false,
    left: 8,
    top: 8,
  },
  actions: {
    show: (state, { rows, anchor }: { rows: RadioMenuRow[]; anchor: MenuAnchorBox }) => ({ ...state, rows, anchor, open: true, placed: false }),
    place: (state, { left, top }: { left: number; top: number }) => ({ ...state, left, top, placed: true }),
    hide: state => state.open ? { ...state, open: false, placed: false, anchor: null } : state,
  },
});

/** 開いているメニューの持ち主と選択の処理。関数なので状態には置かず、radio-menu.ts が入れ替える。 */
export const radioMenuHooks: { owner: MenuAnchor | null; pick(key: string): void; close(): void } = {
  owner: null, pick: () => {}, close: () => {},
};
