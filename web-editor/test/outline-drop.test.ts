import assert from "node:assert/strict";
import test from "node:test";
import { dropPlan, headingMoves, sectionRoots } from "../src/outline-drop.ts";

// level は見出しの段階(1 は null と同じ)。
const rows = (...levels: number[]) => levels.map((level, index) => ({ index, level: level > 1 ? level : null, hidden: false }));

test("the level is limited to one below the previous heading and to what the deepest heading of the section allows", () => {
  // A(1) A1(2) A11(3) B(1) C(1)
  const list = rows(1, 2, 3, 1, 1);
  assert.equal(dropPlan(list, true, 4, 5, 3)?.level, 2, "末尾(B の後ろ・見出し1の直後)は2まで");
  assert.equal(dropPlan(list, true, 4, 3, 3)?.level, 3, "A11(3)の直後は3が上限");
  assert.equal(dropPlan(list, true, 4, 1, 3)?.level, 2, "A の直下は A+1 まで");
  assert.equal(dropPlan(list, true, 4, 2, 3)?.level, 3, "A1 の直下は3まで");
  assert.equal(dropPlan(list, true, 0, 4, 3)?.level, 1, "A(1)+A1(2)+A11(3) は深さ2の節なので1のまま");
  assert.equal(dropPlan(list, true, 3, 5, 0)?.level, 1, "段階は1より小さくならない");
  assert.equal(dropPlan(list, false, 4, 3, 3)?.level, 1, "入れ子にできないモードでは段階を変えない");
});

test("a section cannot be dropped inside itself, but can stay in place to change its level", () => {
  const list = rows(1, 2, 1);
  assert.equal(dropPlan(list, true, 0, 1, 1), null);
  assert.equal(dropPlan(list, true, 0, 0, 1)?.level, 1);
  assert.equal(dropPlan(list, true, 0, 2, 1)?.level, 1, "節の直後は同じ位置");
  assert.equal(dropPlan(list, true, 5, 0, 1), null, "存在しない見出し");
});

test("hidden rows under a collapsed heading are not the previous heading", () => {
  // A(1) A1(2, 隠れている) B(1): B の前に落とすとき、直前の見出しは A
  const list = rows(1, 2, 1, 1);
  list[1]!.hidden = true;
  assert.equal(dropPlan(list, true, 3, 2, 3)?.level, 2, "A の下(閉じている)なので A+1 まで");
  list[1]!.hidden = false;
  assert.equal(dropPlan(list, true, 3, 2, 3)?.level, 3, "開いていれば A1 の下に入れる");
});

test("headingMoves tells which context menu operations are available", () => {
  // A(1) A1(2) A2(2) B(1)
  const list = rows(1, 2, 2, 1);
  assert.deepEqual(headingMoves(list, true, 1), { up: null, down: 3, promote: true, demote: false });
  assert.deepEqual(headingMoves(list, true, 2), { up: 1, down: null, promote: true, demote: true });
  assert.deepEqual(headingMoves(list, true, 0), { up: null, down: 4, promote: false, demote: false });
  assert.deepEqual(headingMoves(list, false, 3), { up: 0, down: null, promote: false, demote: false });
  assert.deepEqual(headingMoves(list, true, 9), { up: null, down: null, promote: false, demote: false });
});

test("several sections move together: levels shift by the same amount and every section must stay within 1 to 3", () => {
  // A(1) A1(2) B(1) C(2) D(1)
  const list = rows(1, 2, 1, 2, 1);
  assert.deepEqual(sectionRoots(list, [0, 1, 4]), [0, 4], "選んだ節の中の見出しは数えない");
  assert.deepEqual(sectionRoots(list, [4, 0, 4, 9]), [0, 4], "本文の順にそろえ、重複と存在しない見出しは捨てる");
  assert.equal(dropPlan(list, true, [0, 4], 3, 1)?.level, 1);
  assert.equal(dropPlan(list, true, [2, 3], 5, 3)?.level, 2, "B(1)+C(2) の節は幅1までしか下げられない");
  assert.equal(dropPlan(list, true, [0, 4], 1, 2), null, "A の節の中(A1 の前)には落とせない");
  assert.equal(dropPlan(list, true, [1, 4], 0, 1), null, "A1(2) を A の前へ段階1にすると D(1) が 0 になる");
  assert.equal(dropPlan(list, true, [0, 4], 5, 3)?.level, 2, "A(1)+A1(2) は幅1までしか下げられない");
});

test("headingMoves for a selection moves the whole block", () => {
  // A(1) B(1) C(1) D(1)
  const list = rows(1, 1, 1, 1);
  assert.deepEqual(headingMoves(list, true, [1, 2]), { up: 0, down: 4, promote: false, demote: true });
  assert.deepEqual(headingMoves(list, true, [0, 1]), { up: null, down: 3, promote: false, demote: false }, "先頭は上へ行けず、A を下げる先の見出しがない");
});
