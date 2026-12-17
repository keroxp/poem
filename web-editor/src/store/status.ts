import { createStore } from "poetic";

export const initialStatus = {
  desktop: false, bottom: false, backdrop: false, outline: false, format: "",
  bottomTitle: "下部パネルを開閉", backdropTitle: "背景", outlineTitle: "アウトラインモード",
  position: "", lineCount: "", message: "",
};
export type StatusState = typeof initialStatus;

const number = new Intl.NumberFormat("ja");
export function cursorStatus(line: number, column: number, lines: number, outline: boolean, format = "") {
  return {
    position: `${number.format(line)}行・${number.format(column)}列`,
    lineCount: `全 ${number.format(lines)} 行`,
    outline,
    format,
  };
}

export const statusStore = createStore({
  initial: initialStatus,
  actions: {
    sync(state, patch: Partial<StatusState>) {
      for (const key of Object.keys(patch) as (keyof StatusState)[]) {
        if (state[key] !== patch[key]) return { ...state, ...patch };
      }
      return state;
    },
  },
});
