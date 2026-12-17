import assert from "node:assert/strict";
import test from "node:test";
import {
  clampSlideshowInterval, draggedPosition, intervalBounds, normalizeLayout, normalizeSlideshow,
  pickSlideshowNext, positionGap, reorderWallpaperIds, slideshowIntervalMs, stepWallpaperId, wallpaperControls, wallpaperLabel,
} from "../src/window-view.ts";

const base = { loading: false, hasImage: true, count: 1, enabled: true, slideshowEnabled: false, measurable: true, movableX: true, movableY: true };

test("画像がなければ、選択以外の壁紙の操作を押せない", () => {
  const state = wallpaperControls({ ...base, hasImage: false, count: 0, measurable: false });
  assert.equal(state.chooseDisabled, false);
  assert.equal(state.removeDisabled, true);
  assert.equal(state.prevNextDisabled, true);
  assert.equal(state.toggleDisabled, true);
  assert.equal(state.fitDisabled, true);
  assert.equal(state.centerDisabled, true);
  assert.equal(state.previewHidden, true);
  assert.equal(state.empty, true);
  assert.equal(state.countHidden, true);
  assert.equal(state.hintHidden, true);
  assert.equal(state.slideshowDisabled, true);
  assert.equal(state.slideshowFieldsDisabled, true);
});

test("画像が1枚のときは前後切替とスライドショーは無効、2枚以上で有効になる", () => {
  const one = wallpaperControls({ ...base, count: 1, slideshowEnabled: true });
  assert.equal(one.prevNextDisabled, true);
  assert.equal(one.slideshowDisabled, true);
  assert.equal(one.slideshowFieldsDisabled, true);

  const twoOff = wallpaperControls({ ...base, count: 2, slideshowEnabled: false });
  assert.equal(twoOff.prevNextDisabled, false);
  assert.equal(twoOff.slideshowDisabled, false);
  assert.equal(twoOff.slideshowFieldsDisabled, true);

  const twoOn = wallpaperControls({ ...base, count: 2, slideshowEnabled: true });
  assert.equal(twoOn.slideshowFieldsDisabled, false);
});

test("読み込み中は画像の選択も含めてすべて押せない", () => {
  const state = wallpaperControls({ ...base, count: 3, loading: true, slideshowEnabled: true });
  assert.equal(state.chooseDisabled, true);
  assert.equal(state.removeDisabled, true);
  assert.equal(state.prevNextDisabled, true);
  assert.equal(state.slideshowDisabled, true);
  assert.equal(state.xDisabled, true);
});

test("画像追加中も表示中の壁紙のドラッグ案内は維持し、操作だけを止める", () => {
  const loading = wallpaperControls({ ...base, loading: true });
  assert.equal(loading.movable, true);
  assert.equal(loading.centerDisabled, true);
  assert.equal(wallpaperControls({ ...base, loading: true, movableX: false, movableY: false }).movable, false);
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

test("画像ごとのレイアウトは範囲外や壊れた値を安全に正規化する", () => {
  assert.deepEqual(normalizeLayout(null), { fit: "cover", x: 50, y: 50 });
  assert.deepEqual(normalizeLayout({ fit: "contain", x: 120, y: -5 }), { fit: "contain", x: 100, y: 0 });
  assert.deepEqual(normalizeLayout({ fit: "other", x: 33.4, y: Number.NaN }), { fit: "cover", x: 33, y: 50 });
});

test("スライドショー設定は単位ごとの上下限で正規化し、ミリ秒へ換算する", () => {
  assert.deepEqual(intervalBounds("seconds"), { min: 5, max: 3600 });
  assert.deepEqual(intervalBounds("minutes"), { min: 1, max: 1440 });
  assert.equal(clampSlideshowInterval(1, "seconds"), 5);
  assert.equal(clampSlideshowInterval(9999, "seconds"), 3600);
  assert.equal(clampSlideshowInterval(0, "minutes"), 1);
  assert.equal(clampSlideshowInterval(Number.NaN, "seconds"), 30);

  const normalized = normalizeSlideshow({ enabled: true, unit: "seconds", interval: 2, order: "random" });
  assert.deepEqual(normalized, { enabled: true, unit: "seconds", interval: 5, order: "random" });
  assert.equal(slideshowIntervalMs(normalized), 5000);
  assert.equal(slideshowIntervalMs({ interval: 3, unit: "minutes" }), 180_000);
});

test("順送り・逆送り・ランダム選択は2枚以上のとき循環し、現在と同じ画像を選ばない", () => {
  const ids = ["a", "b", "c"];
  assert.equal(stepWallpaperId(["a"], "a", 1), null);
  assert.equal(stepWallpaperId(ids, "a", 1), "b");
  assert.equal(stepWallpaperId(ids, "c", 1), "a");
  assert.equal(stepWallpaperId(ids, "a", -1), "c");

  assert.equal(pickSlideshowNext(ids, "b", "sequential"), "c");
  assert.equal(pickSlideshowNext(["a"], "a", "random"), null);
  assert.equal(pickSlideshowNext(ids, "b", "random", () => 0), "a");
  assert.equal(pickSlideshowNext(ids, "b", "random", () => 0.99), "c");
  assert.equal(wallpaperLabel("sunset.png", 0), "sunset.png");
  assert.equal(wallpaperLabel("   ", 2), "壁紙 3");
});

test("ドラッグによる壁紙の並び替えは前後の挿入位置を反映し、変化がないときは null を返す", () => {
  const ids = ["a", "b", "c"];
  assert.deepEqual(reorderWallpaperIds(ids, "c", "a", false), ["c", "a", "b"]);
  assert.deepEqual(reorderWallpaperIds(ids, "a", "b", true), ["b", "a", "c"]);
  assert.deepEqual(reorderWallpaperIds(ids, "a", "c", true), ["b", "c", "a"]);
  assert.equal(reorderWallpaperIds(ids, "a", "b", false), null);
  assert.equal(reorderWallpaperIds(ids, "b", "b", true), null);
  assert.equal(reorderWallpaperIds(ids, "x", "a", false), null);
});
