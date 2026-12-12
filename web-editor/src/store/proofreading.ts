import { createStore } from "poetic";

export interface RuleRow { key: string; text: string; label: string }

export interface ProofreadingState {
  rows: RuleRow[];
  count: string;
  moreHidden: boolean;
  emptyText: string;
  emptyHidden: boolean;
  clearDisabled: boolean;
  status: string;
  failed: string;
  statusHidden: boolean;
}

/** 校正タブの表示状態。入力欄の値は入力欄が持ち、ここには入れない。 */
export const proofreadingStore = createStore({
  initial: {
    rows: [], count: "", moreHidden: true, emptyText: "", emptyHidden: true,
    clearDisabled: true, status: "", failed: "false", statusHidden: true,
  } as ProofreadingState,
  actions: {
    sync: (state, next: Partial<ProofreadingState>) => ({ ...state, ...next }),
  },
});
