import { createStore } from "poetic";

export const catalogResults = createStore({
  initial: { matched: 0, total: 0 },
  actions: {
    update: (_, matched: number, total: number) => ({ matched, total }),
  },
});
