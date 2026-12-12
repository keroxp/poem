import assert from "node:assert/strict";
import test from "node:test";
import { draggedPosition, positionGap, wallpaperControls } from "../src/window-view.ts";

const base = { loading: false, hasImage: true, enabled: true, measurable: true, movableX: true, movableY: true };

test("画像がなければ、選択以外の壁紙の操作を押せない", () => {
  const state = wallpaperControls({ ...base, hasImage: false, measurable: false });
  assert.equal(state.chooseDisabled, false);
  assert.equal(state.removeDisabled, true);
  assert.equal(state.toggleDisabled, true);
  assert.equal(state.fitDisabled, true);
  assert.equal(state.centerDisabled, true);
  assert.equal(state.previewHidden, true);
});

test("読み込み中は画像の選択も含めてすべて押せない", () => {
  const state = wallpaperControls({ ...base, loading: true });
  assert.equal(state.chooseDisabled, true);
  assert.equal(state.removeDisabled, true);
  assert.equal(state.xDisabled, true);
});

test("壁紙を隠している間は、表示方法と透明度と位置を変えられない", () => {
  const state = wallpaperControls({ ...base, enabled: false });
  assert.equal(state.toggleDisabled, false);
  assert.equal(state.removeDisabled, false);
  assert.equal(state.fitDisabled, true);
  assert.equal(state.transparencyDisabled, true);
  assert.equal(state.centerDisabled, true);
  assert.equal(state.movable, false);
});

test("余白のある向きだけ位置を動かせる", () => {
  const state = wallpaperControls({ ...base, movableY: false });
  assert.equal(state.xDisabled, false);
  assert.equal(state.yDisabled, true);
  assert.equal(state.centerDisabled, false);
  assert.equal(state.movable, true);
});

test("ドラッグした量に応じて位置を動かし、0〜100に収める。余白がなければ動かさない", () => {
  assert.equal(draggedPosition(50, 20, 100), 70);
  assert.equal(draggedPosition(50, 80, 100), 100);
  assert.equal(draggedPosition(50, -80, 100), 0);
  assert.equal(draggedPosition(42, 30, 0), 42);
});

test("cover は切り抜き、contain は余白を、動かせる幅として求める", () => {
  const box = { width: 200, height: 100 }, wide = { width: 400, height: 100 };
  assert.deepEqual(positionGap("cover", box, wide), { x: -200, y: 0 });
  assert.deepEqual(positionGap("contain", box, wide), { x: 0, y: 50 });
});
