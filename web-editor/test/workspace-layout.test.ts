import assert from "node:assert/strict";
import test from "node:test";
import { layoutOf, splitAt, withRatio } from "../src/workspace-layout.ts";
import type { SplitTree } from "../src/split-tree.ts";

const tree: SplitTree<string> = {
  direction: "row", ratio: 0.4,
  children: [{ group: "a" }, { direction: "column", ratio: 0.25, children: [{ group: "b" }, { group: "c" }] }],
};

test("分割木から各ペインの領域と境界線の位置を求める", () => {
  const { panes, dividers } = layoutOf(tree);
  assert.deepEqual(panes.map(p => p.id), ["a", "b", "c"]);
  assert.deepEqual(panes[0], { id: "a", x: 0, y: 0, w: 40, h: 100 });
  assert.deepEqual(panes[1], { id: "b", x: 40, y: 0, w: 60, h: 25 });
  assert.deepEqual(panes[2], { id: "c", x: 40, y: 25, w: 60, h: 75 });
  assert.deepEqual(dividers.map(d => d.path), ["", "1"]);
  assert.deepEqual(dividers[0]!.line, { x: 40, y: 0, w: 0, h: 100 });
  assert.deepEqual(dividers[1]!.line, { x: 40, y: 25, w: 60, h: 0 });
});

test("位置を指して比率を変える。ほかの部分は共有したまま", () => {
  const next = withRatio(tree, "1", 0.5);
  assert.equal(splitAt(next, "1")!.ratio, 0.5);
  assert.equal(splitAt(next, "")!.ratio, 0.4);
  assert.equal((next as any).children[0], (tree as any).children[0]);
  assert.equal(splitAt(tree, "11"), null);
  assert.equal(withRatio({ group: "x" }, "", 0.3).hasOwnProperty("ratio"), false);
});
