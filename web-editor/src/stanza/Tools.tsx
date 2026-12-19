import { defineDerived, defineRef, defineStore, html, type ElementHandle, type Props, type StanzaDefinition } from "poetic";
import { focusTargets } from "@/focus-registry.ts";
import { panelsHooks } from "@/store/panels.ts";
import { hintsStore } from "@/store/hints.ts";
import { toolsStore } from "@/store/tools.ts";
import { toolLabels, toolsIn, type ToolName } from "@/tool-layout.ts";
import { FindingsCount, FindingsList } from "./FindingsList.tsx";
import { icon } from "./icon.ts";
import { LibraryList, type LibraryActions } from "./LibraryList.tsx";
import { OutlineList } from "./OutlineList.tsx";
import { toolControls } from "./ToolControls.tsx";

/** 道具(文書一覧・アウトライン・校正)の中身が、アプリ本体へ依頼する操作。App から各パネルへ受け渡す。 */
export interface ToolActions extends LibraryActions {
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
}

/** 親から子へ、道具の操作をそのまま渡すための取り出し。 */
export const toolActions = (props: Props<ToolActions>) => ({
  register: props.register, open: props.open, select: props.select, add: props.add, toggle: props.toggle, command: props.command,
  menu: props.menu, finish: props.finish, newGroup: props.newGroup, newNote: props.newNote, outlineJump: props.outlineJump, outlineToggle: props.outlineToggle, outlineMove: props.outlineMove, outlineMenu: props.outlineMenu,
  findingJump: props.findingJump, findingFix: props.findingFix, findingMore: props.findingMore,
  toggleCollapse: props.toggleCollapse, openMenu: props.openMenu,
});

const classes: Record<ToolName, string> = { library: "desktop-notes desktop-tool", outline: "outline-panel desktop-tool", notation: "notation-panel desktop-tool" };

/**
 * 1つの道具。置かれているパネルの中での位置(data-order・data-first・data-last)と、2つ並んでいるか(data-shared)を持ち、
 * 並べ方は CSS が決める。パネルが違っても同じ DOM の順序で置かれ、動かすと作り直される。
 */
function createTool(name: ToolName) {
  const Controls = toolControls[name];
  return (props: Props<ToolActions>): StanzaDefinition => {
    const tools = defineStore(toolsStore);
    const hints = defineStore(hintsStore);
    const view = defineDerived(tools, state => {
      const side = state.sides[name];
      const inside = toolsIn(state, side);
      const index = inside.indexOf(name);
      return {
        panel: side, order: index * 2,
        first: index === 0 ? "" : null, last: index === inside.length - 1 ? "" : null, shared: inside.length > 1 ? "true" : null,
      };
    });
    const section = defineRef("section");
    const newGroup = defineRef("button");
    const header = (
      <header class="panel-header desktop-library-header">
        {name === "library" ? <h2>文書</h2>
          : name === "outline" ? <h2 id="outline-title">アウトライン</h2>
            : <h2 id="notation-title">校正 <FindingsCount /></h2>}
        {name === "library" ? (
          <>
            <button type="button" class="panel-header-button bar-button" ref={newGroup} title="新規グループ" aria-label="新規グループ" onClick={props.newGroup}>{icon("newGroup")}</button>
            <button type="button" class="panel-header-button bar-button" title={hints.bind.newNote} aria-label="新規メモ" onClick={props.newNote}>{icon("plus")}</button>
          </>
        ) : null}
        <Controls toggleCollapse={props.toggleCollapse} openMenu={props.openMenu} />
      </header>
    );
    const body = name === "library"
      ? <div class="library-host"><LibraryList register={props.register} open={props.open} select={props.select} add={props.add} toggle={props.toggle}
        command={props.command} menu={props.menu} finish={props.finish} /></div>
      : name === "outline" ? <OutlineList jump={props.outlineJump} toggle={props.outlineToggle} move={props.outlineMove} menu={props.outlineMenu} />
        : <FindingsList jump={props.findingJump} fix={props.findingFix} more={props.findingMore} />;
    return {
      view: html(
        <section class={classes[name]} data-tool={name} data-panel={view.bind.panel} data-order={view.bind.order}
          data-first={view.bind.first} data-last={view.bind.last} data-shared={view.bind.shared} ref={section} aria-label={toolLabels[name]}>
          {header}
          {body}
        </section>,
      ),
      connect: ({ use, signal }) => {
        const element = use(section);
        const rect = () => element.getBoundingClientRect();
        panelsHooks.toolRect[name] = rect;
        // 移動で作り直されたとき、新しい登録を古いインスタンスの破棄で消さない。
        signal.addEventListener("abort", () => { if (panelsHooks.toolRect[name] === rect) delete panelsHooks.toolRect[name]; });
        if (name === "library") focusTargets.set("new-group", use(newGroup), signal);
      },
    };
  };
}

export const tools = { library: createTool("library"), outline: createTool("outline"), notation: createTool("notation") };
