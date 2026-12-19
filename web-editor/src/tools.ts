import { radioMenu } from "./radio-menu.ts";
import { panelsHooks } from "./store/panels.ts";
import type { MenuAnchor } from "./store/radio-menu.ts";
import { toolsStore } from "./store/tools.ts";
import { parseToolLayout, serializeToolLayout, sideLabels, toolsIn, type Side, type ToolName } from "./tool-layout.ts";

// サイドバーの道具(文書一覧・アウトライン・校正)を、左・右・下のどこへでも移せるようにする。
// 同じパネルに2つ置いたときは、境目をドラッグして比率を変え、それぞれ折りたためる。
// ボタンと境目は ToolControls・ToolSplitter が描く。ここは道具の要素をパネルへ並べ替え、保存と、メニューの開閉をつなぐ。
interface Panels { setOpen(side: Side, open: boolean): void }

const storageKey = "poem-tool-layout";

export function installTools(panels: Panels) {
  const { actions } = toolsStore;
  const menu = radioMenu();

  let saved: string | null = null;
  try { saved = localStorage.getItem(storageKey); } catch { /* 保存できない環境では既定の配置で始める。 */ }
  actions.restore(parseToolLayout(saved));

  function move(name: ToolName, side: Side) {
    const from = toolsStore.get().sides[name];
    if (from === side) return;
    actions.move({ name, side });
    panels.setOpen(side, true);
    // 道具がなくなった右・下のパネルは閉じる。左は文書名の表示や設定が残るので閉じない。
    if (from !== "left" && !toolsIn(toolsStore.get(), from).length) panels.setOpen(from, false);
  }

  // ドラッグが終わるまで保存しない。
  let last = serializeToolLayout(toolsStore.get());
  toolsStore.subscribe(state => {
    if (state.dragging) return;
    const next = serializeToolLayout(state);
    if (next === last) return;
    last = next;
    try { localStorage.setItem(storageKey, next); } catch { /* この起動中は保持する。 */ }
  });

  // 道具の見出し・境目のスタンザから届く操作。
  return {
    toggleCollapse: (name: ToolName) => actions.toggleCollapse(name),
    // 場所の変更は、バーのボタンから開く共通のメニューで選ぶ。
    openMenu: (name: ToolName, button: MenuAnchor) => menu.toggle(button, {
      expanded: open => actions.menu(open ? name : null),
      items: (Object.entries(sideLabels) as [Side, string][]).map(([value, label]) => ({ value, label })),
      current: toolsStore.get().sides[name],
      select: side => move(name, side),
    }),
    // ドラッグ中は、開始時に測った寸法を使う。
    splitMeasure(side: Side, gap: number) {
      const vertical = side === "bottom"; // 下部パネルでは道具が横に並ぶ。境目は縦線になる。
      const [first, second] = toolsIn(toolsStore.get(), side).map(name => panelsHooks.toolRect[name]?.());
      if (!first || !second) return { start: 0, total: 1 };
      return {
        start: vertical ? first.left : first.top,
        total: (vertical ? second.right - first.left : second.bottom - first.top) - gap,
      };
    },
    splitRatio(side: Side, ratio: number, drag: boolean) {
      actions.dragging(drag ? side : null);
      actions.setRatio({ side, ratio });
    },
    splitRelease: () => actions.dragging(null),
    getState() {
      const state = toolsStore.get();
      return {
        library: state.sides.library,
        outline: state.sides.outline,
        notation: state.sides.notation,
        splits: { ...state.splits },
        collapsed: { ...state.collapsed },
      };
    },
    applyPatch(patch: {
      library?: Side;
      outline?: Side;
      notation?: Side;
      splits?: Partial<Record<Side, number>>;
      collapsed?: Partial<Record<ToolName, boolean>>;
    }) {
      for (const name of ["library", "outline", "notation"] as ToolName[]) {
        const nextSide = patch[name];
        if (nextSide) move(name, nextSide);
      }
      if (patch.splits) {
        for (const [side, ratio] of Object.entries(patch.splits) as [Side, number][]) {
          if (typeof ratio === "number" && Number.isFinite(ratio)) actions.setRatio({ side, ratio });
        }
      }
      if (patch.collapsed) {
        const current = toolsStore.get();
        for (const [name, wantCollapsed] of Object.entries(patch.collapsed) as [ToolName, boolean][]) {
          if (typeof wantCollapsed === "boolean" && current.collapsed[name] !== wantCollapsed) {
            actions.toggleCollapse(name);
          }
        }
      }
    },
  };
}
