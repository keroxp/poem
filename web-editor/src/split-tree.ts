// ペイン分割の二分木の操作と、保存形式との変換。DOM には触れない純粋関数だけを置く。
// 葉の型 L は任意(workspace.ts ではペイン、テストでは文字列など)。

export type Direction = "row" | "column";
export type SplitTree<L> = { group: L } | { direction: Direction; ratio: number; children: [SplitTree<L>, SplitTree<L>] };

/** 保存形式の葉。tabs はタブの並び、doc は表示していた文書、preview はプレビュー中のタブ。 */
export interface SavedLeaf { tabs: string[]; doc?: string | undefined; preview?: string | undefined }
export type SavedTree = SavedLeaf | { direction: Direction; ratio: number; children: [SavedTree, SavedTree] };

export const [minRatio, maxRatio] = [0.15, 0.85];
export const clampRatio = (ratio: number) => Math.min(maxRatio, Math.max(minRatio, ratio));

/** 葉を左上から順に並べる。 */
export const leavesOf = <L>(node: SplitTree<L>): L[] =>
  "group" in node ? [node.group] : node.children.flatMap(child => leavesOf(child));

/**
 * 葉 target を make の結果で置き換えた木を返す。make が null を返すと葉を取り除き、残った兄弟が親の位置に繰り上がる。
 * 木全体が消えたら null。元の木は変えない(分割の比率は引き継ぐ)。
 */
export function replaceLeaf<L>(node: SplitTree<L>, target: L, make: (leaf: SplitTree<L>) => SplitTree<L> | null): SplitTree<L> | null {
  if ("group" in node) return node.group === target ? make(node) : node;
  const [a, b] = node.children.map(child => replaceLeaf(child, target, make));
  if (!a) return b ?? null;
  if (!b) return a;
  return { ...node, children: [a, b] };
}

/** 葉 target を2つに分ける。right は target の右、down は下に added を置く。 */
export const splitLeaf = <L>(node: SplitTree<L>, target: L, added: L, direction: "right" | "down") =>
  replaceLeaf(node, target, leaf => ({ direction: direction === "right" ? "row" : "column", ratio: 0.5, children: [leaf, { group: added }] }))!;

/** 葉 target を取り除く。最後の葉は取り除かない(元の木を返す)。 */
export const removeLeaf = <L>(node: SplitTree<L>, target: L) => replaceLeaf(node, target, () => null) ?? node;

/** 葉がエディタ部のどの縁に接しているか。top は上端、start は左上の角、end は右上の角。 */
export interface Edges { top: boolean; start: boolean; end: boolean }

/** 各葉の縁の位置(見出しを最上段の帯に置くか、角の開閉ボタンの分を空けるかを決める)。 */
export function edgesOf<L>(tree: SplitTree<L>) {
  const edges = new Map<L, Edges>();
  const walk = (node: SplitTree<L>, top: boolean, start: boolean, end: boolean) => {
    if ("group" in node) edges.set(node.group, { top, start: top && start, end: top && end });
    else if (node.direction === "row") {
      walk(node.children[0], top, start, false);
      walk(node.children[1], top, false, end);
    } else {
      walk(node.children[0], top, start, end);
      walk(node.children[1], false, start, end);
    }
  };
  walk(tree, true, true, true);
  return edges;
}

/** 保存形式にする。葉の中身は leaf で決める。 */
export function serializeTree<L>(node: SplitTree<L>, leaf: (group: L) => SavedLeaf): SavedTree {
  return "group" in node
    ? leaf(node.group)
    : { direction: node.direction, ratio: node.ratio, children: [serializeTree(node.children[0], leaf), serializeTree(node.children[1], leaf)] };
}

/** 復元した葉。doc は表示する文書(保存した doc がなければ先頭のタブ)。 */
export interface RevivedLeaf { tabs: string[]; doc: string; preview: string | undefined }

/**
 * 保存したデータから木を戻す。壊れた値・存在しない文書・重複は捨て、タブが残らないペインは取り除く。
 * 何も残らなければ null。
 */
export function reviveTree(value: unknown, exists: (id: string) => boolean): SplitTree<RevivedLeaf> | null {
  if (!value || typeof value !== "object") return null;
  const node = value as Partial<SavedLeaf> & { direction?: unknown; ratio?: unknown; children?: unknown };
  if ("tabs" in node) {
    const tabs = Array.isArray(node.tabs) ? [...new Set(node.tabs.filter((id): id is string => typeof id === "string" && exists(id)))] : [];
    if (!tabs.length) return null;
    const preview = typeof node.preview === "string" && tabs.includes(node.preview) ? node.preview : undefined;
    const doc = typeof node.doc === "string" && tabs.includes(node.doc) ? node.doc : tabs[0]!;
    return { group: { tabs, doc, preview } };
  }
  if (!Array.isArray(node.children) || node.children.length !== 2) return null;
  const a = reviveTree(node.children[0], exists), b = reviveTree(node.children[1], exists);
  if (!a || !b) return a ?? b;
  return { direction: node.direction === "column" ? "column" : "row", ratio: clampRatio(Number(node.ratio) || 0.5), children: [a, b] };
}

/** 葉の型を変える(復元した葉からペインを作るときなど)。形と比率はそのまま。 */
export function mapTree<A, B>(node: SplitTree<A>, map: (leaf: A) => B): SplitTree<B> {
  return "group" in node
    ? { group: map(node.group) }
    : { direction: node.direction, ratio: node.ratio, children: [mapTree(node.children[0], map), mapTree(node.children[1], map)] };
}
