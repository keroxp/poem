// 分割木から、各ペインの表示領域と境界線の位置を求める。DOM に触れない純粋関数。
// ペインは親を固定したまま、この領域を CSS で配置する(親の付け替えでスクロール位置や選択を失わないため)。
import type { SplitTree } from "./split-tree.ts";

/** エディタ部全体に対する割合(0〜100)。 */
export interface Area { x: number; y: number; w: number; h: number }

export interface PaneArea extends Area { id: string }

export interface DividerArea {
  /** 木の中の位置。0 は先の子、1 は後ろの子。木の変更をまたいで同じ境界を指す。 */
  path: string;
  direction: "row" | "column";
  ratio: number;
  /** 境界線の位置(row は縦線、column は横線)。 */
  line: Area;
  /** この境界が分けている領域全体。ドラッグの比率はこれに対して求める。 */
  box: Area;
}

export function layoutOf(tree: SplitTree<string>) {
  const panes: PaneArea[] = [];
  const dividers: DividerArea[] = [];
  const walk = (node: SplitTree<string>, box: Area, path: string) => {
    if ("group" in node) {
      panes.push({ id: node.group, ...box });
      return;
    }
    const { direction, ratio } = node;
    const first: Area = direction === "row" ? { ...box, w: box.w * ratio } : { ...box, h: box.h * ratio };
    const second: Area = direction === "row"
      ? { ...box, x: box.x + first.w, w: box.w - first.w }
      : { ...box, y: box.y + first.h, h: box.h - first.h };
    dividers.push({
      path, direction, ratio, box,
      line: direction === "row" ? { x: second.x, y: box.y, w: 0, h: box.h } : { x: box.x, y: second.y, w: box.w, h: 0 },
    });
    walk(node.children[0], first, path + "0");
    walk(node.children[1], second, path + "1");
  };
  walk(tree, { x: 0, y: 0, w: 100, h: 100 }, "");
  return { panes, dividers };
}

/** path の位置にある分割の比率を変えた木。位置がなければ元の木。 */
export function withRatio(tree: SplitTree<string>, path: string, ratio: number): SplitTree<string> {
  if ("group" in tree) return tree;
  if (!path) return { ...tree, ratio };
  const index = path[0] === "1" ? 1 : 0;
  const children = [...tree.children] as [SplitTree<string>, SplitTree<string>];
  children[index] = withRatio(children[index], path.slice(1), ratio);
  return { ...tree, children };
}

/** path の位置にある分割。 */
export function splitAt(tree: SplitTree<string>, path: string): Extract<SplitTree<string>, { direction: unknown }> | null {
  let node = tree;
  for (const step of path) {
    if ("group" in node) return null;
    node = node.children[step === "1" ? 1 : 0];
  }
  return "group" in node ? null : node;
}
