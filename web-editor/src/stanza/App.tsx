import { defineHandler, defineStore, html, type Props, type StanzaDefinition } from "poetic";
import { panelsHooks, panelsStore } from "@/store/panels.ts";
import type { ToolbarState } from "@/store/toolbar.ts";
import { icon } from "./icon.ts";
import { SidePanels } from "./Panels.tsx";
import { BrowserActions, type BrowserAction } from "./Toolbar.tsx";

export interface AppActions {
  /** ブラウザ版の上部の操作。 */
  browserToolbar: ToolbarState;
  browserRun(args: { name: BrowserAction }): void;
  browserCopy(kind: string): Promise<string>;
}

/** 画面の骨組み。サイドバー・上部バー・タイトル帯を描く(エディタ・ダイアログ・状況表示は別のスタンザ)。 */
export const App = (props: Props<AppActions>): StanzaDefinition => {
  const panels = defineStore(panelsStore);
  const toggleLeft = defineHandler(() => panelsHooks.toggle("left"));
  const toggleRight = defineHandler(() => panelsHooks.toggle("right"));
  return {
    view: html(
      <div class="app" id="app">
        <SidePanels.left />
        <SidePanels.right />
        <div class="desktop-topbar">
          <button type="button" class="icon-button sidebar-toggle bar-button" title={panels.bind.leftTitle} aria-label="左サイドバーを開閉"
            aria-pressed={panels.bind.left} onclick={toggleLeft}>{icon("sidebarLeft")}</button>
          <button type="button" class="icon-button sidebar-toggle bar-button" data-side="right" title={panels.bind.rightTitle} aria-label="アウトラインを開閉"
            aria-pressed={panels.bind.right} onclick={toggleRight}>{icon("sidebarRight")}</button>
        </div>
        <header class="toolbar">
          <div class="wordmark"><span class="wordmark-icon" aria-hidden="true">P</span>Poem</div>
          <BrowserActions present={panels.bind.desktop.not()} state={props.bind.browserToolbar} run={props.browserRun} copy={props.browserCopy} />
        </header>
        <SidePanels.bottom />
      </div>,
    ),
  };
};
