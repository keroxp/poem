import { createStore } from "poetic";

export type FindOption = "caseSensitive" | "wholeWord" | "regexp";

export interface FindState {
  caseSensitive: boolean;
  wholeWord: boolean;
  regexp: boolean;
  count: string;
  invalid: boolean;
  replaceOpen: boolean;
}

/** 検索バーごとの表示状態。検索語と置換語は入力欄が持ち、ここには入れない。 */
export function createFindStore(initial: Partial<FindState> = {}) {
  return createStore({
    initial: { caseSensitive: false, wholeWord: false, regexp: false, count: "", invalid: false, replaceOpen: false, ...initial } as FindState,
    actions: {
      sync: (state, next: Partial<FindState>) => ({ ...state, ...next }),
      toggleOption: (state, option: FindOption) => ({ ...state, [option]: !state[option] }),
      setReplaceOpen: (state, replaceOpen: boolean) => ({ ...state, replaceOpen }),
    },
  });
}

export type FindStore = ReturnType<typeof createFindStore>;
