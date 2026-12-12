import { createStore } from "poetic";
import { filterEntries, type Filters } from "@/catalog/filter.ts";

export const catalogStore = createStore({
  initial: { ...filterEntries({ search: "", category: "", status: "" }), theme: "paper" },
  actions: {
    filter: (state, filters: Filters) => ({ ...state, ...filterEntries(filters) }),
    selectTheme: (state, theme: string) => ({ ...state, theme }),
  },
});
