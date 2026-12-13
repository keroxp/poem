import { createStore } from "poetic";

export interface FindingRow {
  key: string;
  index: number;
  text: string;
  location: string;
  fixLabel: string;
}

export const findingsStore = createStore({
  initial: { rows: [] as FindingRow[], count: "", message: "確認中…", moreHidden: true },
  actions: {
    checking(state) {
      return state.message === "確認中…" ? state : { ...state, message: "確認中…" };
    },
    show(_state, rows: FindingRow[], total: number, message: string) {
      return { rows, count: total ? total.toLocaleString("ja") : "", message, moreHidden: rows.length >= total };
    },
  },
});
