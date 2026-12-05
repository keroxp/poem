import assert from "node:assert/strict";
import test from "node:test";
import { clampSize, editorMinWidth, fitSize, parseLayout } from "../src/panel-layout.ts";

test("大きさは範囲内の整数に収める", () => {
  assert.equal(clampSize(160, 480, 100), 160);
  assert.equal(clampSize(160, 480, 999), 480);
  assert.equal(clampSize(160, 480, 200.6), 201);
});

test("数値でない大きさは最小値になる(NaN を CSS に出さない)", () => {
  assert.equal(clampSize(160, 480, Number.NaN), 160);
  assert.equal(clampSize(80, 520, Number.POSITIVE_INFINITY), 80);
});

test("保存した文字列が壊れていれば空のレイアウト", () => {
  assert.deepEqual(parseLayout(null), {});
  assert.deepEqual(parseLayout("{"), {});
  assert.deepEqual(parseLayout("[1]"), {});
  assert.deepEqual(parseLayout("3"), {});
  assert.deepEqual(parseLayout('{"width":200}'), { width: 200 });
});

test("型が合わない保存値は捨てる(数値の文字列、真偽値の文字列など)", () => {
  assert.deepEqual(parseLayout('{"width":"abc","rightWidth":"200","bottomHeight":null}'), {});
  assert.deepEqual(parseLayout('{"sidebarOpen":"false","rightOpen":1,"formatOpen":false}'), { formatOpen: false });
  assert.deepEqual(parseLayout('{"width":200,"bottomOpen":true,"unknown":1}'), { width: 200, bottomOpen: true });
});

test("実効的な大きさは、置けるスペースを超えず、エディタの最小幅を残す", () => {
  // 幅 960px で左右とも 480px を要求しても、左は 960 - 320 - 480 = 160px まで。
  assert.equal(fitSize(160, 480, 480, 960 - editorMinWidth - 480), 160);
  assert.equal(fitSize(160, 480, 300, 960 - editorMinWidth), 300);
  assert.equal(fitSize(160, 480, 999, 960 - editorMinWidth), 480);
});

test("ウィンドウが狭いときは、スペースいっぱいまで縮め、負の値にはしない", () => {
  assert.equal(fitSize(160, 480, 300, 100), 100);
  assert.equal(fitSize(160, 480, 300, -50), 0);
  assert.equal(fitSize(80, 520, 200, 500), 200);
});
