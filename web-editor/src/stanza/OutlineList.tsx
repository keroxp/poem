import { defineEach, defineHandler, defineStore, html, type Props, type StanzaDefinition } from "poetic";
import { outlineStore } from "@/store/outline.ts";
import { icon } from "./icon.ts";

export const OutlineList = (props: Props<{ jump(index: number): void; toggle(index: number): void; move(source: number, gap: number, level: number): void; menu(index: number): void }>): StanzaDefinition => {
  const outline = defineStore(outlineStore);
  const rows = defineEach(outline, state => state.rows, row => `${row.index}:${row.level}:${row.text}`);

  // 見出しをドラッグして、節ごと別の位置へ移す。縦の位置で落とす場所を、横の位置で入れる階層を決める。
  // 持っている行・落とす線・落とし先のグループの枠は、store の行に持たせる。
  const dragType = "application/x-poem-heading";
  const noDrag = { source: null, gap: null, level: 1 };
  const indent = 12;
  const indexOf = (key: string | undefined) => (key === undefined ? null : Number.parseInt(key, 10));
  /** 横の位置から入れたい階層を求める。見出し1の文字の左端を1、1段下がるごとに indent だけ右。 */
  const levelAt = (event: DragEvent) => {
    const list = event.currentTarget as Element | null;
    const first = list?.querySelector("li");
    if (!list || !first) return 1;
    const pad = Number.parseFloat(getComputedStyle(list).getPropertyValue("--list-row-pad")) || 9;
    return Math.round((event.clientX - first.getBoundingClientRect().left - pad) / indent) + 1;
  };
  const dragStart = defineHandler<DragEvent>(({ use }, event) => {
    const index = indexOf(use(rows).keyOf(event));
    if (index === null || !event.dataTransfer) return;
    event.dataTransfer.setData(dragType, String(index));
    event.dataTransfer.effectAllowed = "move";
    use(outline).actions.drag({ source: index, gap: null, level: 1 });
  });
  const dragOver = defineHandler<DragEvent>(({ use }, event) => {
    const { rows: all, drag } = use(outline).get();
    const { source } = drag;
    if (source === null) return;
    const key = use(rows).keyOf(event);
    const index = indexOf(key);
    const element = key === undefined ? undefined : use(rows).element(key);
    let gap = drag.gap;
    // 行と行のすきまの上では、いまの落とし先を保つ(消すと線がチラつく)。横の動きだけ段階に反映する。
    if (element && index !== null) {
      const rect = element.getBoundingClientRect();
      const lower = event.clientY > rect.top + rect.height / 2;
      let end = source + 1;
      while (end < all.length && (all[end]!.level ?? 1) > (all[source]!.level ?? 1)) end++;
      if (index === source) gap = source;
      else if (index > source && index < end) gap = end;
      else if (!lower) gap = index;
      else {
        gap = index + 1;
        while (gap < all.length && all[gap]!.hidden) gap++;
      }
    }
    if (gap === null) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    use(outline).actions.drag({ source, gap, level: levelAt(event) });
  });
  const drop = defineHandler<DragEvent>(({ use }, event) => {
    const { source, gap, level } = use(outline).get().drag;
    if (source === null || gap === null) return;
    event.preventDefault();
    use(outline).actions.drag(noDrag);
    use(props).move(source, gap, level);
  });
  const dragLeave = defineHandler<DragEvent>(({ use }, event) => {
    const { source, gap } = use(outline).get().drag;
    const list = event.currentTarget as Element | null;
    if (gap === null || (event.relatedTarget instanceof Node && list?.contains(event.relatedTarget))) return;
    use(outline).actions.drag({ source, gap: null, level: 1 });
  });
  const contextMenu = defineHandler<MouseEvent>(({ use }, event) => {
    const index = indexOf(use(rows).keyOf(event));
    if (index === null) return;
    event.preventDefault();
    use(props).menu(index);
  });
  const dragEnd = defineHandler(({ use }) => { use(outline).actions.drag(noDrag); });
  return {
    view: html(
      <ol class="outline-list list-view" onContextMenu={contextMenu} onDragOver={dragOver} onDragLeave={dragLeave} onDrop={drop}>
        {rows.map(row => (
          <li data-level={row.bind.level} hidden={row.bind.hidden} draggable={row.bind.draggable} data-index={row.bind.index}
            data-dragging={row.bind.dragging} data-drop={row.bind.drop} data-drop-level={row.bind.dropLevel}
            onDragStart={dragStart} onDragEnd={dragEnd}>
            <button type="button" class="list-row" title={row.bind.text} aria-current={row.bind.current}
              onClick={props.jump.with(row.bind.index)}>
              <span present={row.bind.editing.not()} class="list-row-label">{row.bind.text}</span>
              <input present={row.bind.editing} type="text" class="list-row-input" aria-label="見出し" />
            </button>
            <button type="button" class="icon-button bar-button outline-toggle" aria-label="見出しを開閉" aria-expanded={row.bind.expanded}
              hidden={row.bind.expanded.not()} onClick={props.toggle.with(row.bind.index)}>{icon("chevronDown")}</button>
          </li>
        ))}
      </ol>,
    ),
  };
};
