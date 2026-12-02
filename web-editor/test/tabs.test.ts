import assert from "node:assert/strict";
import test from "node:test";
import { addTab, neighbourTab, receiveTab, removeTab, reorderTab, tabAt } from "../src/tabs.ts";

test("プレビューで開くと、既存のプレビューを同じ位置で置き換える", () => {
  assert.deepEqual(addTab({ tabs: ["a", "b", "c"], preview: "b" }, "x", "preview"), { tabs: ["a", "x", "c"], preview: "x", evicted: "b" });
});

test("プレビューがなければ、プレビューでも末尾に足す", () => {
  assert.deepEqual(addTab({ tabs: ["a"] }, "x", "preview"), { tabs: ["a", "x"], preview: "x", evicted: undefined });
});

test("固定で開くと末尾に足し、既存のプレビューは残す", () => {
  assert.deepEqual(addTab({ tabs: ["a", "b"], preview: "b" }, "x"), { tabs: ["a", "b", "x"], preview: "b", evicted: undefined });
});

test("タブにある文書は、pin のときだけプレビューを固定にする", () => {
  const list = { tabs: ["a", "b"], preview: "b" };
  assert.deepEqual(addTab(list, "b", "pin"), { tabs: ["a", "b"], preview: undefined });
  assert.deepEqual(addTab(list, "b"), { tabs: ["a", "b"], preview: "b" });
  assert.deepEqual(addTab(list, "b", "preview"), { tabs: ["a", "b"], preview: "b" });
  assert.deepEqual(addTab(list, "a", "pin"), { tabs: ["a", "b"], preview: "b" });
});

test("元の並びは変えない", () => {
  const tabs = ["a", "b"];
  addTab({ tabs, preview: "b" }, "x", "preview");
  receiveTab({ tabs, preview: "b" }, "x", true);
  assert.deepEqual(tabs, ["a", "b"]);
});

test("同じペインでの並べ替え", () => {
  assert.deepEqual(reorderTab(["a", "b", "c"], "a", "c", true), ["b", "c", "a"]);
  assert.deepEqual(reorderTab(["a", "b", "c"], "c", "a"), ["c", "a", "b"]);
  assert.deepEqual(reorderTab(["a", "b", "c"], "a"), ["b", "c", "a"]);
});

test("並びが変わらない・動かせない並べ替えは null", () => {
  assert.equal(reorderTab(["a", "b", "c"], "b", "c"), null);       // c の前 = いまの位置
  assert.equal(reorderTab(["a", "b", "c"], "b", "a", true), null); // a の後ろ = いまの位置
  assert.equal(reorderTab(["a", "b", "c"], "c"), null);            // すでに末尾
  assert.equal(reorderTab(["a", "b"], "b", "b"), null);            // 自分自身の上
  assert.equal(reorderTab(["a", "b"], "x", "a"), null);            // ない文書
  assert.equal(reorderTab(["a", "b"], "a", "x"), null);            // ない目標
});

test("別のペインから固定タブを受け取る", () => {
  assert.deepEqual(receiveTab({ tabs: ["a", "b"], preview: "b" }, "x", false, "a", true), { tabs: ["a", "x", "b"], preview: "b", evicted: undefined });
  assert.deepEqual(receiveTab({ tabs: ["a", "b"] }, "x", false), { tabs: ["a", "b", "x"], preview: undefined, evicted: undefined });
});

test("プレビューのタブを受け取ると、受け取る側のプレビューを置き換える", () => {
  // 位置を指定しなければ、置き換えたプレビューの位置に入る。
  assert.deepEqual(receiveTab({ tabs: ["a", "p", "b"], preview: "p" }, "x", true), { tabs: ["a", "x", "b"], preview: "x", evicted: "p" });
  // 位置を指定すれば、その位置に入る。
  assert.deepEqual(receiveTab({ tabs: ["a", "p", "b"], preview: "p" }, "x", true, "b", true), { tabs: ["a", "b", "x"], preview: "x", evicted: "p" });
});

test("受け取る側にすでにある文書は、指定がなければ同じ位置のまま", () => {
  assert.deepEqual(receiveTab({ tabs: ["a", "x", "b"] }, "x", false), { tabs: ["a", "x", "b"], preview: undefined, evicted: undefined });
  // 受け取る側でプレビューだった文書を固定タブとして受け取ると、固定になる。
  assert.deepEqual(receiveTab({ tabs: ["a", "x"], preview: "x" }, "x", false), { tabs: ["a", "x"], preview: undefined, evicted: undefined });
});

test("受け取る側にない目標を指定したら null", () => {
  assert.equal(receiveTab({ tabs: ["a"] }, "x", false, "zzz"), null);
  assert.equal(receiveTab({ tabs: ["a"] }, "x", false, "x"), null);
});

test("閉じたあとに表示するのは右隣、右端なら左隣", () => {
  const tabs = ["a", "b", "c"];
  assert.equal(neighbourTab(tabs, tabs, "b"), "c");
  assert.equal(neighbourTab(tabs, tabs, "c"), "b");
  assert.equal(neighbourTab(tabs, tabs, "a"), "b");
  assert.equal(neighbourTab(["a"], ["a"], "a"), undefined);
});

test("隣のタブは、表示しているタブ(存在する文書)から選ぶ", () => {
  // b は削除済みで表示していない。
  assert.equal(neighbourTab(["a", "b", "c"], ["a", "c"], "a"), "c");
});

test("タブを閉じると、プレビューだったならプレビューも外れる", () => {
  assert.deepEqual(removeTab({ tabs: ["a", "b"], preview: "b" }, "b"), { tabs: ["a"], preview: undefined });
  assert.deepEqual(removeTab({ tabs: ["a", "b"], preview: "b" }, "a"), { tabs: ["b"], preview: "b" });
});

test("n 番目のタブ。0 は右端", () => {
  const tabs = ["a", "b", "c"];
  assert.equal(tabAt(tabs, 1), "a");
  assert.equal(tabAt(tabs, 3), "c");
  assert.equal(tabAt(tabs, 0), "c");
  assert.equal(tabAt(tabs, 4), undefined);
  assert.equal(tabAt([], 0), undefined);
});
