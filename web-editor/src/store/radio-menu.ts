import { createStore } from "poetic";

export interface RadioMenuRow { key: string; label: string; checked: boolean }

/** 開いているラジオメニューの項目。メニューは同時に1つだけ開くので、ストアも1つで足りる。 */
export const radioMenuStore = createStore({
  initial: { rows: [] as RadioMenuRow[] },
  actions: {
    show: (_, rows: RadioMenuRow[]) => ({ rows }),
  },
});
