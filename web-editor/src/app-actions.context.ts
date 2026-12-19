import { createContext, type ElementHandle } from "poetic";
import type { LibraryActions } from "./stanza/LibraryList.tsx";
import type { Side, ToolName } from "./tool-layout.ts";

/** アプリ本体（main.ts）からサイドパネル・道具群へ静的に注入する操作。 */
export interface AppShellActions extends LibraryActions {
  newGroup(): void;
  newNote(): void;
  outlineJump(index: number): void;
  outlineToggle(index: number): void;
  outlineMove(sources: number[], gap: number, level: number): void;
  outlineMenu(index: number): void;
  findingJump(index: number): void;
  findingFix(index: number): void;
  findingMore(): void;
  toggleCollapse(name: ToolName): void;
  openMenu(name: ToolName, button: ElementHandle): void;
  splitMeasure(side: Side, gap: number): { start: number; total: number };
  splitRatio(side: Side, ratio: number, drag: boolean): void;
  splitRelease(side: Side): void;
  openSettings(): void;
}

const noop = () => {};

export const appActionsContext = createContext<AppShellActions>("app-actions", {
  default: {
    register: noop, open: noop, select: noop, add: noop, toggle: noop, command: noop, menu: noop, finish: noop,
    newGroup: noop, newNote: noop,
    outlineJump: noop, outlineToggle: noop, outlineMove: noop, outlineMenu: noop,
    findingJump: noop, findingFix: noop, findingMore: noop,
    toggleCollapse: noop, openMenu: noop,
    splitMeasure: () => ({ start: 0, total: 1 }), splitRatio: noop, splitRelease: noop,
    openSettings: noop,
  },
});
