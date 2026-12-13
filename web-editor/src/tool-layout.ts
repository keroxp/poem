// 道具(文書一覧・アウトライン・校正)の置き場所・折りたたみ・境目の比率。DOM に触れない判断だけを置く。
// 反映は store/tools.ts とスタンザ(ToolControls・ToolSplitter)、並べ替えと保存は tools.ts が行う。

export type Side = "left" | "right" | "bottom";
export type ToolName = "library" | "outline" | "notation";

export const sideLabels: Record<Side, string> = { left: "左サイドバー", right: "右サイドバー", bottom: "下部パネル" };
export const toolLabels: Record<ToolName, string> = { library: "文書", outline: "アウトライン", notation: "校正" };
export const toolHomes: Record<ToolName, Side> = { library: "left", outline: "right", notation: "bottom" };
export const toolNames = Object.keys(toolLabels) as ToolName[];
export const sides = Object.keys(sideLabels) as Side[];

export const [minRatio, maxRatio] = [0.15, 0.85];
export const clampRatio = (ratio: number) => Math.min(maxRatio, Math.max(minRatio, ratio));

export interface ToolLayout {
  sides: Record<ToolName, Side>;
  /** 同じパネルに並ぶ道具の順。移した道具は末尾に付く。 */
  order: ToolName[];
  /** 2つ並んだパネルの、先の道具が占める比率。 */
  splits: Record<Side, number>;
  collapsed: Record<ToolName, boolean>;
}

/** 保存した文字列から配置を読む。壊れている・知らない値は既定値に戻す。 */
export function parseToolLayout(text: string | null): ToolLayout {
  let saved: any = {};
  try { saved = JSON.parse(text ?? "null") ?? {}; } catch { /* 既定値を使う。 */ }
  if (typeof saved !== "object") saved = {};
  const side = (name: ToolName): Side => (typeof saved[name] === "string" && saved[name] in sideLabels ? saved[name] : toolHomes[name]) as Side;
  return {
    sides: Object.fromEntries(toolNames.map(name => [name, side(name)])) as Record<ToolName, Side>,
    order: [...toolNames],
    splits: Object.fromEntries(sides.map(key => [key, clampRatio(Number(saved.splits?.[key]) || 0.5)])) as Record<Side, number>,
    collapsed: Object.fromEntries(toolNames.map(name => [name, saved.collapsed?.[name] === true])) as Record<ToolName, boolean>,
  };
}

/** 保存する値。順は保存しない。 */
export const serializeToolLayout = ({ sides, splits, collapsed }: ToolLayout) => JSON.stringify({ ...sides, splits, collapsed });

export const toolsIn = (layout: ToolLayout, side: Side) => layout.order.filter(name => layout.sides[name] === side);

export interface ToolArrangement {
  /** 同じパネルに2つ置かれている。 */
  shared: boolean;
  collapsed: boolean;
  /** 2つとも開いているときの flex-grow。それ以外は 1。 */
  grow: number;
}

export interface SplitterArrangement {
  /** 2つとも開いているときだけ境目を出す。 */
  present: boolean;
  ratio: number;
}

/** 各道具の見え方と、パネルごとの境目。 */
export function arrange(layout: ToolLayout) {
  const tools = {} as Record<ToolName, ToolArrangement>;
  const splitters = {} as Record<Side, SplitterArrangement>;
  for (const side of sides) {
    const inside = toolsIn(layout, side);
    const shared = inside.length === 2;
    const open = inside.map(name => !layout.collapsed[name]);
    for (const [index, name] of inside.entries()) {
      const both = shared && open[0] && open[1];
      const ratio = layout.splits[side];
      tools[name] = {
        shared,
        collapsed: shared && layout.collapsed[name],
        grow: both ? (index === 0 ? ratio : 1 - ratio) : 1,
      };
    }
    splitters[side] = { present: shared && open[0]! && open[1]!, ratio: layout.splits[side] };
  }
  return { tools, splitters };
}

/** 道具を別のパネルへ移す。同じ場所なら null。 */
export function moveTool(layout: ToolLayout, name: ToolName, side: Side): ToolLayout | null {
  if (layout.sides[name] === side) return null;
  return { ...layout, sides: { ...layout.sides, [name]: side }, order: [...layout.order.filter(other => other !== name), name] };
}
