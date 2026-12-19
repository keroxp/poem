import { defineContext, defineDerived, defineRef, defineStore, html, type StanzaDefinition } from "poetic";
import { appActionsContext } from "@/app-actions.context.ts";
import { focusTargets } from "@/focus-registry.ts";
import { panelsHooks } from "@/store/panels.ts";
import { hintsStore } from "@/store/hints.ts";
import { toolsStore } from "@/store/tools.ts";
import { toolLabels, toolsIn, type ToolName } from "@/tool-layout.ts";
import { FindingsCount, FindingsList } from "./FindingsList.tsx";
import { icon } from "./icon.ts";
import { LibraryList } from "./LibraryList.tsx";
import { OutlineList } from "./OutlineList.tsx";
import { toolControls } from "./ToolControls.tsx";

const classes: Record<ToolName, string> = { library: "desktop-notes desktop-tool", outline: "outline-panel desktop-tool", notation: "notation-panel desktop-tool" };

/**
 * 1つの道具。置かれているパネルの中での位置(data-order・data-first・data-last)と、2つ並んでいるか(data-shared)を持ち、
 * 並べ方は CSS が決める。パネルが違っても同じ DOM の順序で置かれ、動かすと作り直される。
 */
function createTool(name: ToolName) {
  const Controls = toolControls[name];
  return (): StanzaDefinition => {
    const actions = defineContext(appActionsContext);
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
            <button type="button" class="panel-header-button bar-button" ref={newGroup} title="新規グループ" aria-label="新規グループ" onClick={actions.newGroup}>{icon("newGroup")}</button>
            <button type="button" class="panel-header-button bar-button" title={hints.bind.newNote} aria-label="新規メモ" onClick={actions.newNote}>{icon("plus")}</button>
          </>
        ) : null}
        <Controls />
      </header>
    );
    const body = name === "library"
      ? <div class="library-host"><LibraryList /></div>
      : name === "outline" ? <OutlineList />
        : <FindingsList />;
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
