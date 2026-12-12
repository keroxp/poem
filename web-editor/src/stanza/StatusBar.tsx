import { defineRef, html, type Props, type StanzaDefinition } from "poetic";
import type { StatusState } from "@/store/status.ts";
import { icon } from "./icon.ts";

export const StatusBar = (props: Props<{
  state: StatusState;
  toggleBottom(): void;
  toggleOutline(): void;
  toggleBackdrop(): void;
  openWindow(): void;
  backdropMenu(): void;
}>): StanzaDefinition => {
  const state = props.bind.state.bind;
  const backdrop = defineRef("button");
  const outline = defineRef("button");
  return {
    view: html(
      <footer class="status">
        <span class="status-left">
          <button type="button" class="sidebar-toggle bar-button" data-side="bottom" title={state.bottomTitle}
            aria-label="下部パネルを開閉" aria-pressed={state.bottom} onClick={props.toggleBottom}>{icon("bottomPanel")}</button>
          <button ref={backdrop} type="button" class="topbar-button bar-button status-button" data-toggle-backdrop=""
            title={state.backdropTitle} aria-label="背景" aria-pressed={state.backdrop} hidden={state.desktop.not()}>{icon("backdrop")}</button>
          <button ref={outline} type="button" class="topbar-button bar-button status-button" data-toggle-outline=""
            title={state.outlineTitle} aria-label="アウトラインモード" aria-pressed={state.outline} hidden={state.desktop.not()}
            onClick={props.toggleOutline}>{icon("outlineMode")}</button>
          <span id="position">{state.position}</span>
        </span>
        <span id="save-status" role="status">{state.message}</span>
        <span id="line-count">{state.lineCount}</span>
      </footer>,
    ),
    connect: ({ use, signal }) => {
      // 本文の選択とフォーカスを維持したままモードを切り替える。
      use(outline).addEventListener("mousedown", event => event.preventDefault(), { signal });
      use(backdrop).addEventListener("click", event => {
        if (event.altKey) use(props).openWindow();
        else use(props).toggleBackdrop();
      }, { signal });
      use(backdrop).addEventListener("contextmenu", event => {
        event.preventDefault();
        use(props).backdropMenu();
      }, { signal });
    },
  };
};
