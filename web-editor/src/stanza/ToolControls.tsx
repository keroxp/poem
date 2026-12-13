import { defineDerived, defineHandler, defineRef, defineStore, html, type ElementHandle, type Props, type StanzaDefinition } from "poetic";
import { toolsStore } from "@/store/tools.ts";
import { arrange, toolLabels, type ToolName } from "@/tool-layout.ts";
import { icon } from "./icon.ts";

type Controls = {
  toggleCollapse(name: ToolName): void;
  /** 場所の変更メニューを、ボタンを起点に開閉する。 */
  openMenu(name: ToolName, button: ElementHandle): void;
};

/** 道具の見出しに置く、折りたたみと場所の変更のボタン。2つ置かれているときだけ折りたためる。 */
function createToolControls(name: ToolName) {
  const label = toolLabels[name];
  return (props: Props<Controls>): StanzaDefinition => {
    const tools = defineStore(toolsStore);
    const view = defineDerived(tools, state => {
      const { shared, collapsed } = arrange(state).tools[name];
      return { shared, collapsed, expanded: !collapsed, menu: state.menu === name };
    });
    const move = defineRef("button");
    const collapse = defineHandler(({ use }) => use(props).toggleCollapse(name));
    const openMenu = defineHandler(({ use }) => use(props).openMenu(name, use(move)));
    return {
      view: html(
        <span class="tool-controls" data-shared={view.bind.shared} data-collapsed={view.bind.collapsed}>
          <button type="button" class="tool-collapse panel-header-button bar-button" title={`「${label}」を折りたたむ・開く`}
            aria-label={`「${label}」を折りたたむ・開く`} aria-expanded={view.bind.expanded} hidden={view.bind.shared.not()}
            onClick={collapse}>{icon("chevronDown")}</button>
          <button type="button" class="tool-move panel-header-button bar-button" title={`「${label}」の場所を変更`}
            aria-label={`「${label}」の場所を変更`} aria-haspopup="menu" aria-expanded={view.bind.menu} ref={move}
            onClick={openMenu}>{icon("more")}</button>
        </span>,
      ),
    };
  };
}

export const LibraryControls = createToolControls("library");
export const OutlineControls = createToolControls("outline");
export const NotationControls = createToolControls("notation");
export const toolControls = { library: LibraryControls, outline: OutlineControls, notation: NotationControls };
