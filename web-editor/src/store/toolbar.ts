import { createStore } from "poetic";

export const headingChoices = ["本文", "見出し1", "見出し2", "見出し3"].map((label, value) => ({ label, value }));

export const initialToolbar = {
  heading: "本文", onTitle: false, expanded: false,
  bold: false, italic: false, underline: false, strike: false, "inline-code": false,
  emphasis: false, ruby: false, link: false,
  "bullet-list": false, "numbered-list": false, quote: false, code: false,
};
export type ToolbarState = typeof initialToolbar;
export type Toggle = Exclude<keyof ToolbarState, "heading" | "onTitle" | "expanded">;

export function createToolbarStore() {
  return createStore({
    initial: initialToolbar,
    actions: {
      sync(state, next: Partial<ToolbarState>) {
        return (Object.keys(next) as (keyof ToolbarState)[]).some(key => next[key] !== state[key]) ? { ...state, ...next } : state;
      },
    },
  });
}
