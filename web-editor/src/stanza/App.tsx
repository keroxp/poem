import { defineDerived, defineHandler, defineStore, html, type Props, type StanzaDefinition } from "poetic";
import { panelsHooks, panelsStore } from "@/store/panels.ts";
import type { ToolbarState } from "@/store/toolbar.ts";
import { icon } from "./icon.ts";
import { SidePanels } from "./Panels.tsx";
import { type ToolActions } from "./Tools.tsx";
import { BrowserActions, type BrowserAction } from "./Toolbar.tsx";

export type AppActions = ToolActions & {
  splitMeasure(side: "left" | "right" | "bottom", gap: number): { start: number; total: number };
  splitRatio(side: "left" | "right" | "bottom", ratio: number, drag: boolean): void;
  splitRelease(side: "left" | "right" | "bottom"): void;
  openSettings(): void;
  /** ブラウザ版の上部の操作。 */
  browserToolbar: ToolbarState;
  browserRun(args: { name: BrowserAction }): void;
  browserCopy(kind: string): Promise<string>;
};

/** 画面の骨組み。サイドバー・上部バー・タイトル帯を描く(エディタ・ダイアログ・状況表示は別のスタンザ)。 */
export const App = (props: Props<AppActions>): StanzaDefinition => {
  const panels = defineStore(panelsStore);
  const view = defineDerived(panels, state => ({ web: !state.desktop }));
  const toggleLeft = defineHandler(() => panelsHooks.toggle("left"));
  const toggleRight = defineHandler(() => panelsHooks.toggle("right"));
  const forward = {
    register: props.register, open: props.open, select: props.select, add: props.add, toggle: props.toggle, command: props.command,
    menu: props.menu, finish: props.finish, newGroup: props.newGroup, newNote: props.newNote, outlineJump: props.outlineJump, outlineToggle: props.outlineToggle, outlineMove: props.outlineMove, outlineMenu: props.outlineMenu,
    findingJump: props.findingJump, findingFix: props.findingFix, findingMore: props.findingMore,
    toggleCollapse: props.toggleCollapse, openMenu: props.openMenu,
    splitMeasure: props.splitMeasure, splitRatio: props.splitRatio, splitRelease: props.splitRelease, openSettings: props.openSettings,
  };
  return {
    view: html(
      <div class="app" id="app">
        <SidePanels.left {...forward} />
        <SidePanels.right {...forward} />
        <div class="desktop-topbar">
          <button type="button" class="icon-button sidebar-toggle bar-button" title={panels.bind.leftTitle} aria-label="左サイドバーを開閉"
            aria-pressed={panels.bind.left} onClick={toggleLeft}>{icon("sidebarLeft")}</button>
          <button type="button" class="icon-button sidebar-toggle bar-button" data-side="right" title={panels.bind.rightTitle} aria-label="アウトラインを開閉"
            aria-pressed={panels.bind.right} onClick={toggleRight}>{icon("sidebarRight")}</button>
        </div>
        <header class="toolbar">
          <div class="wordmark"><span class="wordmark-icon" aria-hidden="true">P</span>Poem</div>
          <BrowserActions present={view.bind.web} state={props.bind.browserToolbar} run={props.browserRun} copy={props.browserCopy} />
        </header>
        <SidePanels.bottom {...forward} />
      </div>,
    ),
  };
};
