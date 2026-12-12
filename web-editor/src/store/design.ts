import { createStore } from "poetic";
import { initialDesignState } from "@/design-view.ts";
import type { DesignState } from "@/design-view.ts";

export type { DesignState };

/** 設定の「エディター」タブの表示状態。入力欄の値は欄が持ち、ここには描き直すときの値だけを置く。 */
export const designStore = createStore({
  initial: initialDesignState(),
  actions: {
    sync: (state, next: Partial<DesignState>) => ({ ...state, ...next }),
  },
});
