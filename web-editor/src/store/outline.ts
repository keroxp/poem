import { createStore } from "poetic";

interface OutlineRow {
  index: number;
  text: string;
  level: number | null;
  current: string | null;
}

export const outlineStore = createStore({
  initial: { rows: [] as OutlineRow[], current: -1 },
  actions: {
    sync(state, headings: readonly { text: string; level: number }[], current: number) {
      let changed = headings.length !== state.rows.length;
      const rows = headings.map(({ text, level }, index) => {
        const previous = state.rows[index];
        const depth = level > 1 ? level : null;
        const selected = index === current ? "true" : null;
        if (previous?.text === text && previous.level === depth && previous.current === selected) return previous;
        changed = true;
        return { index, text, level: depth, current: selected };
      });
      return changed ? { rows, current } : state;
    },
    select(state, current: number) {
      if (current === state.current) return state;
      const rows = state.rows.slice();
      if (rows[state.current]) rows[state.current] = { ...rows[state.current], current: null };
      if (rows[current]) rows[current] = { ...rows[current], current: "true" };
      return { rows, current };
    },
  },
});
