import { defineDerived, defineHandler, defineRef, defineState, defineStore, html, type Props, type StanzaDefinition } from "poetic";
import { toolsStore } from "@/store/tools.ts";
import { arrange, type Side } from "@/tool-layout.ts";

export interface SplitterGeometry {
  /** 先の道具の端(ビューポート座標)。 */
  start: number;
  /** 境目を除いた、2つの道具の合計の長さ。 */
  total: number;
}

type Splitter = {
  /** 境目の太さを渡し、2つの道具の寸法を測る。 */
  measure(side: Side, gap: number): SplitterGeometry;
  /** 境目を動かす。drag が true の間は保存しない。 */
  setRatio(side: Side, ratio: number, drag: boolean): void;
  /** ドラッグが終わった。 */
  release(side: Side): void;
};

/** 同じパネルに2つ並んだ道具の境目。下部パネルでは道具が横に並ぶので縦線になる。 */
function createToolSplitter(side: Side) {
  const vertical = side === "bottom";
  return (props: Props<Splitter>): StanzaDefinition => {
    const tools = defineStore(toolsStore);
    const view = defineDerived(tools, state => ({ dragging: state.dragging === side, hidden: !arrange(state).splitters[side].present }));
    const separator = defineRef("div");
    // ドラッグ開始時に測った寸法。インスタンスごとの値なので、定義関数の変数ではなく状態に置く。
    const [drag, dragActions] = defineState({ geometry: null as SplitterGeometry | null }, {
      start: (_, geometry: SplitterGeometry) => ({ geometry }),
      stop: () => ({ geometry: null }),
    });
    const gapOf = (box: DOMRect) => vertical ? box.width : box.height;

    const pointerDown = defineHandler<PointerEvent>(({ use }, event) => {
      event.preventDefault();
      const element = use(separator);
      use(dragActions).start(use(props).measure(side, gapOf(element.getBoundingClientRect())));
      element.setPointerCapture(event.pointerId);
      use(props).setRatio(side, use(tools).get().splits[side], true);
    });
    const pointerMove = defineHandler<PointerEvent>(({ use }, event) => {
      const element = use(separator);
      const { geometry } = use(drag).get();
      if (!geometry || !element.hasPointerCapture(event.pointerId)) return;
      const ratio = ((vertical ? event.clientX : event.clientY) - geometry.start - gapOf(element.getBoundingClientRect()) / 2) / geometry.total;
      use(props).setRatio(side, ratio, true);
    });
    const release = defineHandler(({ use }) => {
      if (!use(drag).get().geometry) return;
      use(dragActions).stop();
      use(props).release(side);
    });
    const reset = defineHandler(({ use }) => use(props).setRatio(side, 0.5, false));
    const keyDown = defineHandler<KeyboardEvent>(({ use }, event) => {
      const step = ({ [vertical ? "ArrowLeft" : "ArrowUp"]: -0.05, [vertical ? "ArrowRight" : "ArrowDown"]: 0.05 } as Record<string, number>)[event.key];
      if (!step) return;
      event.preventDefault();
      use(props).setRatio(side, use(tools).get().splits[side] + step, false);
    });

    return {
      view: html(
        <div class="tool-splitter" role="separator" aria-label="表示の境目" tabindex="0" title="ドラッグで比率を変更（ダブルクリックで半分ずつ）"
          aria-orientation={vertical ? "vertical" : "horizontal"} data-dragging={view.bind.dragging} hidden={view.bind.hidden} ref={separator}
          onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={release} onPointerCancel={release}
          onLostPointerCapture={release} onDblClick={reset} onKeyDown={keyDown} />,
      ),
    };
  };
}

export const toolSplitters: Record<Side, ReturnType<typeof createToolSplitter>> = {
  left: createToolSplitter("left"),
  right: createToolSplitter("right"),
  bottom: createToolSplitter("bottom"),
};
