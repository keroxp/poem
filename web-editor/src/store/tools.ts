import { createStore } from "poetic";
import { clampRatio, moveTool, parseToolLayout, type Side, type ToolLayout, type ToolName } from "@/tool-layout.ts";

export interface ToolsState extends ToolLayout {
  /** 場所の変更メニューを開いている道具。 */
  menu: ToolName | null;
  /** 境目をドラッグしているパネル。保存はドラッグが終わってから行う。 */
  dragging: Side | null;
}

export const initialTools: ToolsState = { ...parseToolLayout(null), menu: null, dragging: null };

/** 道具の配置。保存した値は tools.ts が起動時に `restore` で入れる。 */
export const toolsStore = createStore({
  initial: initialTools,
  actions: {
    restore: (state, layout: ToolLayout) => ({ ...state, ...layout }),
    move: (state, { name, side }: { name: ToolName; side: Side }) => {
      const next = moveTool(state, name, side);
      return next ? { ...state, ...next } : state;
    },
    toggleCollapse: (state, name: ToolName) => ({ ...state, collapsed: { ...state.collapsed, [name]: !state.collapsed[name] } }),
    setRatio: (state, { side, ratio }: { side: Side; ratio: number }) => {
      const next = clampRatio(ratio);
      return state.splits[side] === next ? state : { ...state, splits: { ...state.splits, [side]: next } };
    },
    menu: (state, menu: ToolName | null) => state.menu === menu ? state : { ...state, menu },
    dragging: (state, dragging: Side | null) => state.dragging === dragging ? state : { ...state, dragging },
  },
});
