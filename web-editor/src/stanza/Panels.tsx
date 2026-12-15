import { defineDerived, defineHandler, defineRef, defineState, defineStore, html, type Props, type StanzaDefinition } from "poetic";
import { panelsHooks, panelsStore } from "@/store/panels.ts";
import { toolsStore } from "@/store/tools.ts";
import { toolsIn, type Side } from "@/tool-layout.ts";
import { icon } from "./icon.ts";
import { tools, toolActions, type ToolActions } from "./Tools.tsx";
import { toolSplitters } from "./ToolSplitter.tsx";

type PanelActions = ToolActions & {
  splitMeasure(side: Side, gap: number): { start: number; total: number };
  splitRatio(side: Side, ratio: number, drag: boolean): void;
  splitRelease(side: Side): void;
};

const labels: Record<Side, { resizer: string; hint: string; horizontal: boolean }> = {
  left: { resizer: "サイドバーの幅", hint: "ドラッグで幅を変更（ダブルクリックで元に戻す）", horizontal: false },
  right: { resizer: "右サイドバーの幅", hint: "ドラッグで幅を変更（ダブルクリックで元に戻す）", horizontal: false },
  bottom: { resizer: "下部パネルの高さ", hint: "ドラッグで高さを変更（ダブルクリックで元に戻す）", horizontal: true },
};

/** 左・右・下のパネル。3つの道具のうち、ここに置かれているものだけを描く。 */
function createSidePanel(side: Side) {
  const Splitter = toolSplitters[side];
  const { resizer: resizerLabel, hint, horizontal } = labels[side];
  return (props: Props<PanelActions & { openSettings(): void }>): StanzaDefinition => {
    const tool = defineStore(toolsStore);
    const panels = defineStore(panelsStore);
    const view = defineDerived(tool, state => {
      const inside = toolsIn(state, side);
      return { library: inside.includes("library"), outline: inside.includes("outline"), notation: inside.includes("notation") };
    });
    const shown = defineDerived(panels, state => ({ hidden: !state.desktop }));
    const [drag, dragActions] = defineState({ on: false }, { set: (_, on: boolean) => ({ on }) });
    const dragging = defineDerived(drag, state => ({ on: state.on ? "true" : null }));
    const panel = defineRef("aside");
    const resizer = defineRef("div");
    const down = defineHandler<PointerEvent>(({ use }, event) => {
      event.preventDefault();
      use(resizer).setPointerCapture(event.pointerId);
      use(dragActions).set(true);
      panelsHooks.resizeDown(side, event);
    });
    const move = defineHandler<PointerEvent>(({ use }, event) => {
      if (use(resizer).hasPointerCapture(event.pointerId)) panelsHooks.resizeMove(side, event);
    });
    const end = defineHandler(({ use }) => {
      if (!use(drag).get().on) return;
      use(dragActions).set(false);
      panelsHooks.resizeEnd(side);
    });
    const reset = defineHandler(() => panelsHooks.resizeReset(side));
    const key = defineHandler<KeyboardEvent>((_, event) => panelsHooks.resizeKey(side, event));
    const context = defineHandler<MouseEvent>((_, event) => panelsHooks.sidebarContextMenu(event));

    const update = defineDerived(panels, ({ update: { phase, version } }) => {
      const labels = {
        idle: ["", "", true],
        available: ["download", `Poem ${version} をダウンロード`, false],
        downloading: ["busy", `Poem ${version} をダウンロード・検証しています`, true],
        ready: ["reset", `メモを保存して再起動し、Poem ${version} に更新（次の終了時にも適用）`, false],
        installing: ["busy", "メモを保存して再起動しています", true],
        downloadFailed: ["reset", "更新を準備できませんでした。もう一度ダウンロード", false],
        restartFailed: ["reset", "再起動できませんでした。もう一度再起動", false],
      } as const satisfies Record<typeof phase, readonly [string, string, boolean]>;
      const [symbol, title, disabled] = labels[phase];
      return { symbol, title, disabled, hidden: phase === "idle" };
    });
    const updateClick = defineHandler(({ use }) => panelsHooks.update(use(panels).get().update.phase));
    const forward = toolActions(props);
    const content = (
      <>
        <tools.library present={view.bind.library} {...forward} />
        <tools.outline present={view.bind.outline} {...forward} />
        <tools.notation present={view.bind.notation} {...forward} />
        {side === "left" ? (
          <footer class="desktop-sidebar-footer">
            <button type="button" class="bar-button" data-open-settings="" title={panels.bind.settingsTitle} aria-label="設定" onClick={props.openSettings}>{icon("settings")}</button>
            <button type="button" class="bar-button sidebar-update" hidden={update.bind.hidden} disabled={update.bind.disabled}
              title={update.bind.title} aria-label={update.bind.title} aria-live="polite" onClick={updateClick}>
              <span hidden={update.bind.symbol.is("download").not()}>{icon("download")}</span>
              <span hidden={update.bind.symbol.is("busy").not()} class="update-busy">{icon("reset")}</span>
              <span hidden={update.bind.symbol.is("reset").not()}>{icon("reset")}</span>
            </button>
          </footer>
        ) : null}
        <Splitter measure={props.splitMeasure} setRatio={props.splitRatio} release={props.splitRelease} />
        <div class="desktop-sidebar-resizer" role="separator" aria-orientation={horizontal ? "horizontal" : "vertical"} aria-label={resizerLabel}
          tabindex="0" title={hint} data-dragging={dragging.bind.on} ref={resizer}
          onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end} onDblClick={reset} onKeyDown={key} />
      </>
    );
    const connect: StanzaDefinition["connect"] = ({ use }) => {
      const element = use(panel);
      panelsHooks.panelRect[side] = () => element.getBoundingClientRect();
    };
    return {
      view: html(
        side === "left" ? <aside class="desktop-sidebar" aria-label="文書一覧" hidden={shown.bind.hidden} ref={panel} onContextMenu={context}>{content}</aside>
          : side === "right" ? <aside class="desktop-right-sidebar" aria-label="アウトライン" hidden={shown.bind.hidden} ref={panel}>{content}</aside>
            : <aside class="desktop-bottom-panel" aria-label="下部パネル" hidden={shown.bind.hidden} ref={panel}>{content}</aside>,
      ),
      connect,
    };
  };
}

export const SidePanels = { left: createSidePanel("left"), right: createSidePanel("right"), bottom: createSidePanel("bottom") };
