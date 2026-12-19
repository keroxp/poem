import { defineDerived, defineEach, defineHandler, defineRef, defineState, defineStore, html, Island, type ElementHandle, type Props, type StanzaDefinition } from "poetic";
import { focusTargets } from "@/focus-registry.ts";
import { edgesOf } from "@/split-tree.ts";
import { layoutOf } from "@/workspace-layout.ts";
import { hintsStore } from "@/store/hints.ts";
import { workspaceHooks, workspaceStore, type PaneState } from "@/store/workspace.ts";
import { icon } from "./icon.ts";
import { PaneToolbar } from "./Toolbar.tsx";
import type { Toggle } from "@/store/toolbar.ts";

type Run = (args: { name: Toggle; pane: string }) => void;
type Heading = (pane: string, button: ElementHandle) => void;

type PaneRow = { id: string; x: number; y: number; w: number; h: number; toolbar: boolean; pane: PaneState };

/** 1つのペイン。見出し(タブ・新規メモ・分割)、文字装飾バー、エディタを置く島。 */
const Pane = (props: Props<{ pane: PaneState; toolbar: boolean; x: number; y: number; w: number; h: number; run: Run; heading: Heading }>): StanzaDefinition => {
  const tabs = defineEach(props, p => p.pane.tabs, tab => tab.id);
  const body = defineRef(Island);
  const newNoteButton = defineRef("button");
  const view = defineDerived(props, p => ({
    empty: String(p.pane.empty), active: p.pane.active ? "" : null, top: p.pane.edgeTop ? "" : null,
    start: p.pane.cornerStart ? "" : null, end: p.pane.cornerEnd ? "" : null, drop: p.pane.dropTarget ? "" : null,
    tabsHidden: p.pane.tabs.length === 0,
    splitLabel: p.pane.splitDown ? "エディタを下に分割" : "エディタを右に分割",
    splitTitle: p.pane.splitDown ? p.pane.splitDownTitle : p.pane.splitRightTitle,
    right: !p.pane.splitDown, down: p.pane.splitDown,
  }));
  const activate = defineHandler(({ use }) => workspaceHooks.activate(use(props).pane.id));
  // 右から左へ書く文書では、タブも右から並ぶので、前後を逆にする。
  const afterOf = (rect: DOMRect, event: DragEvent) =>
    getComputedStyle(document.documentElement).direction === "rtl" ? event.clientX < rect.left + rect.width / 2 : event.clientX > rect.left + rect.width / 2;
  const click = defineHandler(({ use }, event) => {
    const key = use(tabs).keyOf(event);
    if (key !== undefined) workspaceHooks.tabClick(use(props).pane.id, key);
  });
  const pin = defineHandler(({ use }, event) => {
    const key = use(tabs).keyOf(event);
    if (key !== undefined) workspaceHooks.tabPin(use(props).pane.id, key);
  });
  const close = defineHandler(({ use }, event) => {
    event.stopPropagation();
    const key = use(tabs).keyOf(event);
    if (key !== undefined) workspaceHooks.tabClose(use(props).pane.id, key);
  });
  const aux = defineHandler<MouseEvent>(({ use }, event) => {
    const key = use(tabs).keyOf(event);
    if (event.button === 1 && key !== undefined) workspaceHooks.tabClose(use(props).pane.id, key);
  });
  const dragStart = defineHandler<DragEvent>(({ use }, event) => {
    const key = use(tabs).keyOf(event);
    if (key !== undefined) workspaceHooks.dragStart(use(props).pane.id, key, event);
  });
  const dragOver = defineHandler<DragEvent>(({ use }, event) => {
    const key = use(tabs).keyOf(event);
    if (key !== undefined) workspaceHooks.dragOverTab(use(props).pane.id, key, afterOf(use(tabs).element(key)!.getBoundingClientRect(), event), event);
  });
  const drop = defineHandler<DragEvent>(({ use }, event) => {
    const key = use(tabs).keyOf(event);
    if (key !== undefined) workspaceHooks.dropTab(use(props).pane.id, key, afterOf(use(tabs).element(key)!.getBoundingClientRect(), event), event);
  });
  const barOver = defineHandler<DragEvent>(({ use }, event) => workspaceHooks.dragOverBar(use(props).pane.id, event));
  const barDrop = defineHandler<DragEvent>(({ use }, event) => workspaceHooks.dropBar(use(props).pane.id, event));
  const paneOver = defineHandler<DragEvent>(({ use }, event) => workspaceHooks.dragOverPane(use(props).pane.id, event));
  const paneLeave = defineHandler<DragEvent>(({ use }, event) => workspaceHooks.dragLeavePane(use(props).pane.id, event));
  const paneDrop = defineHandler<DragEvent>(({ use }, event) => workspaceHooks.dropPane(use(props).pane.id, event));
  const hints = defineStore(hintsStore);
  const newNote = defineHandler(({ use }) => workspaceHooks.newNote(use(props).pane.id));
  const split = defineHandler<MouseEvent>(({ use }, event) => workspaceHooks.split(use(props).pane.id, event.altKey));
  const hover = defineHandler<MouseEvent>(({ use }, event) => workspaceHooks.splitHover(use(props).pane.id, event.altKey, true));
  const leave = defineHandler<MouseEvent>(({ use }, event) => workspaceHooks.splitHover(use(props).pane.id, event.altKey, false));
  return {
    view: html(
      <section class="editor-group" data-empty={view.bind.empty} data-active={view.bind.active} data-edge-top={view.bind.top}
        data-corner-start={view.bind.start} data-corner-end={view.bind.end} data-drop-target={view.bind.drop}
        data-x={props.bind.x} data-y={props.bind.y} data-w={props.bind.w} data-h={props.bind.h}
        onFocusIn={activate} onPointerDown={activate} onDragOver={paneOver} onDragLeave={paneLeave} onDrop={paneDrop}>
        <div class="editor-group-header" onDragOver={barOver} onDrop={barDrop}>
          <div class="desktop-tabs" role="tablist" aria-label="開いている文書" hidden={view.bind.tabsHidden}>
            {tabs.map(tab => (
              <div class="desktop-tab" role="tab" draggable="true" aria-selected={tab.bind.selected} data-preview={tab.bind.preview}
                data-dirty={tab.bind.dirty} data-external={tab.bind.external}
                data-drop={tab.bind.drop} data-dragging={tab.bind.dragging} data-drag-image={tab.bind.dragImage}
                onDblClick={pin} onAuxClick={aux} onDragStart={dragStart} onDragOver={dragOver} onDrop={drop}>
                <button type="button" class="desktop-tab-title" title={tab.bind.tooltip} onClick={click}>
                  <span>{tab.bind.title}</span>
                  <span class="desktop-tab-path" hidden={tab.bind.external.not()}><bdi dir="ltr">{tab.bind.tooltip}</bdi></span>
                </button>
                <span class="desktop-tab-dirty" aria-hidden="true" hidden={tab.bind.external.not()} />
                <button type="button" class="desktop-tab-close bar-button" aria-label="タブを閉じる" title={hints.bind.closeTab} onClick={close}>{icon("plus")}</button>
              </div>
            ))}
          </div>
          <button type="button" class="icon-button topbar-button bar-button" data-new-note="" ref={newNoteButton} aria-label="新規メモ" title={hints.bind.newNote} onClick={newNote}>
            {icon("plus")}
          </button>
          <button type="button" class="icon-button topbar-button bar-button editor-split-button" aria-label={view.bind.splitLabel} title={view.bind.splitTitle}
            onClick={split} onPointerEnter={hover} onPointerMove={hover} onPointerLeave={leave}>
            <span hidden={view.bind.right.not()}>{icon("splitRight")}</span>
            <span hidden={view.bind.down.not()}>{icon("splitDown")}</span>
          </button>
        </div>
        <div class="pane-toolbar">
          <PaneToolbar present={props.bind.toolbar} state={props.bind.pane.bind.toolbar} pane={props.bind.pane.bind.id}
            run={props.run} heading={props.heading} />
        </div>
        <Island class="editor-group-body" ref={body} />
      </section>,
    ),
    connect: ({ use, signal, unsafeElement }) => {
      workspaceHooks.attach(use(props).pane.id, unsafeElement(use(body)));
      focusTargets.set(`new-note:${use(props).pane.id}`, use(newNoteButton), signal);
    },
  };
};

interface DividerProps {
  path: string;
  direction: string;
  ratio: number;
  lx: number; ly: number; lw: number; lh: number;
}

/** 隣り合うペインの境界線。ドラッグ・ダブルクリック・矢印キーで比率を変える。 */
const Divider = (props: Props<DividerProps>): StanzaDefinition => {
  const [drag, dragActions] = defineState({ on: false }, { set: (_, on: boolean) => ({ on }) });
  const view = defineDerived(props, p => ({
    orientation: p.direction === "row" ? "vertical" : "horizontal", now: Math.round(p.ratio * 100),
  }));
  const dragging = defineDerived(drag, state => ({ on: state.on ? "true" : null }));
  const separator = defineRef("div");
  const down = defineHandler<PointerEvent>(({ use }, event) => {
    event.preventDefault();
    use(separator).setPointerCapture(event.pointerId);
    use(dragActions).set(true);
    workspaceHooks.dividerDrag(use(props).path, true);
  });
  const move = defineHandler<PointerEvent>(({ use }, event) => {
    if (!use(drag).get().on || !use(separator).hasPointerCapture(event.pointerId)) return;
    workspaceHooks.dividerMove(use(props).path, event.clientX, event.clientY);
  });
  const release = defineHandler(({ use }) => {
    if (!use(drag).get().on) return;
    use(dragActions).set(false);
    workspaceHooks.dividerDrag(use(props).path, false);
  });
  const reset = defineHandler(({ use }) => workspaceHooks.dividerSet(use(props).path, 0.5));
  const key = defineHandler<KeyboardEvent>(({ use }, event) => {
    const { direction, ratio, path } = use(props);
    const keys = direction === "row" ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
    const step = event.key === keys[0] ? -0.05 : event.key === keys[1] ? 0.05 : 0;
    if (!step) return;
    event.preventDefault();
    workspaceHooks.dividerSet(path, ratio + step);
  });
  return {
    view: html(
      <div class="editor-divider" role="separator" aria-label="ペインの境界" tabindex="0" title="ドラッグで大きさを変更（ダブルクリックで均等にする）"
        aria-orientation={view.bind.orientation} aria-valuenow={view.bind.now} data-direction={props.bind.direction} data-dragging={dragging.bind.on} ref={separator}
        data-x={props.bind.lx} data-y={props.bind.ly} data-w={props.bind.lw} data-h={props.bind.lh}
        onPointerDown={down} onPointerMove={move} onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}
        onDblClick={reset} onKeyDown={key} />,
    ),
  };
};

/** エディタ部。分割木から各ペインの領域と境界線を求め、親を固定したまま CSS で配置する。 */
export const Workspace = (props: Props<{ run: Run; heading: Heading }>): StanzaDefinition => {
  const workspace = defineStore(workspaceStore);
  const model = defineDerived(workspace, state => ({
    split: String(layoutOf(state.tree).panes.length > 1),
    dragging: state.tabDragging ? "true" : null,
  }));
  // 境界線のドラッグや分割ボタンへのホバーでは、変わっていないペインの値は前回と同じオブジェクトを返し、描き直させない。
  const previous = new Map<string, { source: PaneState; top: boolean; start: boolean; end: boolean; pane: PaneState }>();
  const previousRows = new Map<string, { x: number; y: number; w: number; h: number; toolbar: boolean; pane: PaneState; row: PaneRow }>();
  const panes = defineEach(workspace, state => {
    const edges = edgesOf(state.tree);
    const live = layoutOf(state.tree).panes.filter(area => state.panes[area.id]);
    const ids = new Set(live.map(area => area.id));
    for (const id of [...previous.keys()]) if (!ids.has(id)) { previous.delete(id); previousRows.delete(id); }
    return live.map(area => {
      const source = state.panes[area.id]!;
      const top = edges.get(area.id)?.top ?? false, start = edges.get(area.id)?.start ?? false, end = edges.get(area.id)?.end ?? false;
      let cached = previous.get(area.id);
      if (!cached || cached.source !== source || cached.top !== top || cached.start !== start || cached.end !== end) {
        cached = { source, top, start, end, pane: { ...source, edgeTop: top, cornerStart: start, cornerEnd: end } };
        previous.set(area.id, cached);
      }
      const before = previousRows.get(area.id);
      if (before && before.pane === cached.pane && before.x === area.x && before.y === area.y && before.w === area.w && before.h === area.h && before.toolbar === state.toolbar) return before.row;
      const row: PaneRow = { id: area.id, x: area.x, y: area.y, w: area.w, h: area.h, toolbar: state.toolbar, pane: cached.pane };
      previousRows.set(area.id, { x: area.x, y: area.y, w: area.w, h: area.h, toolbar: state.toolbar, pane: cached.pane, row });
      return row;
    });
  }, item => item.id);
  const dividers = defineEach(workspace, state => layoutOf(state.tree).dividers.map(d => ({
    path: d.path, direction: d.direction as string, ratio: d.ratio, lx: d.line.x, ly: d.line.y, lw: d.line.w, lh: d.line.h,
  })), item => "d" + item.path);
  const host = defineRef("main");
  return {
    view: html(
      <main id="editor" aria-label="エディタ" data-split={model.bind.split} data-tab-dragging={model.bind.dragging} ref={host}>
        <div class="editor-panes">{panes.map(item => (
          <Pane pane={item.bind.pane} toolbar={item.bind.toolbar} x={item.bind.x} y={item.bind.y} w={item.bind.w} h={item.bind.h}
            run={props.run} heading={props.heading} />
        ))}</div>
        <div class="editor-dividers">{dividers.map(item => (
          <Divider path={item.bind.path} direction={item.bind.direction} ratio={item.bind.ratio}
            lx={item.bind.lx} ly={item.bind.ly} lw={item.bind.lw} lh={item.bind.lh} />
        ))}</div>
      </main>,
    ),
    connect: ({ use }) => {
      workspaceHooks.hostRect = () => use(host).getBoundingClientRect();
    },
  };
};

