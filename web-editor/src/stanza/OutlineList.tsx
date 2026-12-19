import { defineEach, defineHandler, defineStore, html, type Props, type StanzaDefinition } from "poetic";
import { sectionEnd, sectionRoots } from "@/outline-drop.ts";
import { outlineStore } from "@/store/outline.ts";
import { icon } from "./icon.ts";

export const OutlineList = (props: Props<{ jump(index: number): void; toggle(index: number): void; move(sources: number[], gap: number, level: number): void; menu(index: number): void }>): StanzaDefinition => {
  const outline = defineStore(outlineStore);
  const rows = defineEach(outline, state => state.rows, row => `${row.index}:${row.level}:${row.text}`);

  // 見出しをドラッグして、節ごと別の位置へ移す。縦の位置で落とす場所を、横の位置で入れる階層を決める。
  // 持っている行・落とす線・落とし先のグループの枠は、store の行に持たせる。
  const dragType = "application/x-poem-heading";
  const noDrag = { sources: [] as number[], gap: null, level: 1 };
  const indexOf = (key: string | undefined) => (key === undefined ? null : Number.parseInt(key, 10));
  // 階層は、ドラッグを始めたときの階層からの、横に動いた量で決める(位置そのものではない)。
  // 右手でマウスを上へ動かすと自然に右へ流れるので、1段ごとに大きく動かすまで変えない。左右とも同じ量にする。
  const step = 24;
  let startX = 0, startLevel = 1;
  const levelAt = (event: DragEvent) => startLevel + Math.trunc((event.clientX - startX) / step);
  const dragStart = defineHandler<DragEvent>(({ use }, event) => {
    const index = indexOf(use(rows).keyOf(event));
    if (index === null || !event.dataTransfer) return;
    event.dataTransfer.setData(dragType, String(index));
    event.dataTransfer.effectAllowed = "move";
    // 選んでいる見出しをつかんだら選んだものすべて、選んでいない見出しをつかんだらその1つを動かす。
    const { selection } = use(outline).get();
    const sources = selection.includes(index) ? selection : [index];
    if (!selection.includes(index)) use(outline).actions.choose(index, "set");
    use(outline).actions.drag({ sources, gap: null, level: 1 });
    const { rows: starting } = use(outline).get();
    const first = sectionRoots(starting, sources)[0];
    startX = event.clientX;
    startLevel = first === undefined ? 1 : starting[first]!.level ?? 1;
    // 動かす節の数(選んだ節の中の見出しは、その節と一緒に動くので数えない)。
    const moving = sectionRoots(starting, sources).length;
    if (moving > 1) {
      // 複数をつかんでいるとわかるよう、節の数を付けたドラッグ中の画像に差し替える。
      const { rows: all } = use(outline).get();
      const image = document.createElement("div");
      image.className = "outline-drag-image";
      const label = document.createElement("span");
      label.textContent = all[sources[0]!]?.text ?? "";
      const count = document.createElement("span");
      count.className = "outline-drag-count";
      count.textContent = String(moving);
      image.append(label, count);
      document.body.append(image);
      event.dataTransfer.setDragImage(image, 12, 12);
      setTimeout(() => image.remove());
    }
  });
  const dragOver = defineHandler<DragEvent>(({ use }, event) => {
    const { rows: all, drag } = use(outline).get();
    const { sources } = drag;
    if (!sources.length) return;
    const key = use(rows).keyOf(event);
    const index = indexOf(key);
    const element = key === undefined ? undefined : use(rows).element(key);
    let gap = drag.gap;
    // 行と行のすきまの上では、いまの落とし先を保つ(消すと線がチラつく)。横の動きだけ段階に反映する。
    if (element && index !== null) {
      const rect = element.getBoundingClientRect();
      const lower = event.clientY > rect.top + rect.height / 2;
      // 動かす節の上では、その節の前(見出しの行)か後ろ(中の行)を落とし先にする。
      const own = sectionRoots(all, sources).find(root => index >= root && index < sectionEnd(all, root));
      if (own !== undefined) gap = index === own ? own : sectionEnd(all, own);
      else if (!lower) gap = index;
      else {
        gap = index + 1;
        while (gap < all.length && all[gap]!.hidden) gap++;
      }
    }
    if (gap === null) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    use(outline).actions.drag({ sources, gap, level: levelAt(event) });
  });
  const drop = defineHandler<DragEvent>(({ use }, event) => {
    const { sources, gap, level } = use(outline).get().drag;
    if (!sources.length || gap === null) return;
    event.preventDefault();
    use(outline).actions.drag(noDrag);
    use(props).move(sources, gap, level);
  });
  const dragLeave = defineHandler<DragEvent>(({ use }, event) => {
    const { sources, gap } = use(outline).get().drag;
    const list = event.currentTarget as Element | null;
    if (gap === null || (event.relatedTarget instanceof Node && list?.contains(event.relatedTarget))) return;
    use(outline).actions.drag({ sources, gap: null, level: 1 });
  });
  const contextMenu = defineHandler<MouseEvent>(({ use }, event) => {
    const index = indexOf(use(rows).keyOf(event));
    if (index === null) return;
    event.preventDefault();
    // 選んでいない見出しを右クリックしたら、その1つだけを選ぶ。選んでいるもののどれかなら、選びをそのまま使う。
    if (!use(outline).get().selection.includes(index)) use(outline).actions.choose(index, "set");
    use(props).menu(index);
  });
  // Command/Ctrl+クリックで選びに足す・外す、Shift+クリックで範囲を選ぶ。修飾キーなしは、選びを外してその見出しへ移る。
  const click = defineHandler<MouseEvent>(({ use }, event) => {
    const index = indexOf(use(rows).keyOf(event));
    if (index === null) return;
    if (event.shiftKey) use(outline).actions.choose(index, "range");
    else if (event.metaKey || event.ctrlKey) use(outline).actions.choose(index, "toggle");
    else {
      use(outline).actions.clearSelection();
      use(props).jump(index);
    }
  });
  const dragEnd = defineHandler(({ use }) => { use(outline).actions.drag(noDrag); });
  return {
    view: html(
      <ol class="outline-list list-view" onContextMenu={contextMenu} onDragOver={dragOver} onDragLeave={dragLeave} onDrop={drop}>
        {rows.map(row => (
          <li data-level={row.bind.level} hidden={row.bind.hidden} draggable={row.bind.draggable} data-index={row.bind.index}
            aria-selected={row.bind.selected} data-dragging={row.bind.dragging} data-drop={row.bind.drop} data-drop-level={row.bind.dropLevel}
            onDragStart={dragStart} onDragEnd={dragEnd}>
            <button type="button" class="list-row" title={row.bind.text} aria-current={row.bind.current}
              onClick={click}>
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
