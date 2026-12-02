import assert from "node:assert/strict";
import test from "node:test";
import type { SplitTree } from "../src/split-tree.ts";
import { clampRatio, edgesOf, leavesOf, mapTree, removeLeaf, reviveTree, serializeTree, splitLeaf } from "../src/split-tree.ts";

// 木を短い文字列にする。row(a, column(b, c)) のように書く。
const show = (node: SplitTree<string>): string =>
  "group" in node ? node.group : `${node.direction}(${show(node.children[0])}, ${show(node.children[1])})`;

test("分割すると、右は row、下は column で、元の葉の後ろに入る", () => {
  let tree: SplitTree<string> = { group: "a" };
  tree = splitLeaf(tree, "a", "b", "right");
  tree = splitLeaf(tree, "b", "c", "down");
  assert.equal(show(tree), "row(a, column(b, c))");
  assert.deepEqual(leavesOf(tree), ["a", "b", "c"]);
});

test("葉を取り除くと、残った兄弟が親の位置に繰り上がる", () => {
  const tree = splitLeaf(splitLeaf({ group: "a" }, "a", "b", "right"), "b", "c", "down");
  assert.equal(show(removeLeaf(tree, "b")), "row(a, c)");
  assert.equal(show(removeLeaf(tree, "a")), "column(b, c)");
});

test("最後の葉は取り除かない", () => {
  const tree = { group: "a" };
  assert.equal(removeLeaf(tree, "a"), tree);
});

test("木の操作は元の木を変えず、比率を引き継ぐ", () => {
  const tree: SplitTree<string> = { direction: "row", ratio: 0.3, children: [{ group: "a" }, { group: "b" }] };
  const next = splitLeaf(tree, "b", "c", "down");
  assert.equal(show(tree), "row(a, b)");
  assert.equal("ratio" in next && next.ratio, 0.3);
});

test("縁の位置: 上端の葉と、左上・右上の角", () => {
  const tree = splitLeaf(splitLeaf({ group: "a" }, "a", "b", "right"), "b", "c", "down");
  const edges = edgesOf(tree);
  assert.deepEqual(edges.get("a"), { top: true, start: true, end: false });
  assert.deepEqual(edges.get("b"), { top: true, start: false, end: true });
  assert.deepEqual(edges.get("c"), { top: false, start: false, end: false });
  assert.deepEqual(edgesOf({ group: "a" }).get("a"), { top: true, start: true, end: true });
});

test("縁の位置: 上下に分けたときは、上の葉だけが上端に接し、左右両方の角を持つ", () => {
  const tree = splitLeaf(splitLeaf({ group: "a" }, "a", "b", "down"), "b", "c", "right");
  assert.equal(show(tree), "column(a, row(b, c))");
  const edges = edgesOf(tree);
  assert.deepEqual(edges.get("a"), { top: true, start: true, end: true });
  assert.deepEqual(edges.get("b"), { top: false, start: false, end: false });
  assert.deepEqual(edges.get("c"), { top: false, start: false, end: false });
});

test("保存して復元すると、形・比率・タブが戻る", () => {
  const tree: SplitTree<{ tabs: string[]; doc: string }> = {
    direction: "column", ratio: 0.4,
    children: [{ group: { tabs: ["a", "b"], doc: "b" } }, { group: { tabs: ["c"], doc: "c" } }],
  };
  const saved = JSON.parse(JSON.stringify(serializeTree(tree, leaf => ({ tabs: leaf.tabs, doc: leaf.doc }))));
  const revived = reviveTree(saved, () => true)!;
  assert.deepEqual(mapTree(revived, leaf => `${leaf.tabs.join("+")}@${leaf.doc}`), {
    direction: "column", ratio: 0.4, children: [{ group: "a+b@b" }, { group: "c@c" }],
  });
});

test("復元では、存在しない文書・重複・文字列以外を捨てる", () => {
  const revived = reviveTree({ tabs: ["a", "gone", "a", 3, "b"], doc: "gone", preview: "b" }, id => id !== "gone");
  assert.deepEqual(revived, { group: { tabs: ["a", "b"], doc: "a", preview: "b" } });
});

test("復元では、タブが残らないペインを取り除き、兄弟を繰り上げる", () => {
  const saved = { direction: "row", ratio: 0.5, children: [{ tabs: ["gone"] }, { tabs: ["a"] }] };
  assert.deepEqual(reviveTree(saved, id => id !== "gone"), { group: { tabs: ["a"], doc: "a", preview: undefined } });
  assert.equal(reviveTree({ tabs: ["gone"] }, id => id !== "gone"), null);
});

test("復元では、壊れた値を捨て、比率を範囲内に収める", () => {
  for (const value of [null, 3, "x", [], { children: [{ tabs: ["a"] }] }]) assert.equal(reviveTree(value, () => true), null);
  const revived = reviveTree({ direction: "diagonal", ratio: 9, children: [{ tabs: ["a"] }, { tabs: ["b"] }] }, () => true);
  assert.ok(revived && "ratio" in revived);
  assert.equal(revived.direction, "row");
  assert.equal(revived.ratio, clampRatio(9));
  const noRatio = reviveTree({ direction: "column", children: [{ tabs: ["a"] }, { tabs: ["b"] }] }, () => true);
  assert.equal(noRatio && "ratio" in noRatio && noRatio.ratio, 0.5);
});
