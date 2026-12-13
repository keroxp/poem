import assert from "node:assert/strict";
import test from "node:test";
import { patchPanes, reuseRows } from "../src/workspace-panes.ts";

type Pane = { id: string; empty: boolean; title: string };
const create = (id: string): Pane => ({ id, empty: true, title: "" });

test("値の変わらない更新は、同じ状態を返す", () => {
  const panes = { a: { id: "a", empty: true, title: "x" } };
  assert.equal(patchPanes(panes, { a: { empty: true } }, create), panes);
  assert.equal(patchPanes(panes, { b: null }, create), panes);
});

test("変わった id だけ新しいオブジェクトになり、ほかの id は同じまま残る", () => {
  const a = { id: "a", empty: true, title: "x" }, b = { id: "b", empty: true, title: "y" };
  const next = patchPanes({ a, b }, { a: { title: "z" } }, create);
  assert.notEqual(next.a, a);
  assert.equal(next.a!.title, "z");
  assert.equal(next.b, b);
});

test("無い id への更新は作成し、null は取り除く", () => {
  const added = patchPanes<Pane>({}, { a: { title: "t" } }, create);
  assert.deepEqual(added.a, { id: "a", empty: true, title: "t" });
  assert.deepEqual(patchPanes(added, { a: null }, create), {});
});

test("行の配列は、中身が同じなら前回の配列を返す", () => {
  const before = [{ id: "a", n: 1 }, { id: "b", n: 2 }];
  assert.equal(reuseRows(before, [{ id: "a", n: 1 }, { id: "b", n: 2 }]), before);
  const changed = [{ id: "a", n: 1 }, { id: "b", n: 3 }];
  assert.equal(reuseRows(before, changed), changed);
  const longer = [...before, { id: "c", n: 4 }];
  assert.equal(reuseRows(before, longer), longer);
});
