import assert from "node:assert/strict";
import test from "node:test";
import { clampSize, parseLayout } from "../src/panel-layout.ts";

test("大きさは範囲内の整数に収める", () => {
  assert.equal(clampSize(160, 480, 100), 160);
  assert.equal(clampSize(160, 480, 999), 480);
  assert.equal(clampSize(160, 480, 200.6), 201);
});

test("保存した文字列が壊れていれば空のレイアウト", () => {
  assert.deepEqual(parseLayout(null), {});
  assert.deepEqual(parseLayout("{"), {});
  assert.deepEqual(parseLayout("[1]"), {});
  assert.deepEqual(parseLayout("3"), {});
  assert.deepEqual(parseLayout('{"width":200}'), { width: 200 });
});
