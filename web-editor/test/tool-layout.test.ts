import assert from "node:assert/strict";
import test from "node:test";
import { arrange, moveTool, parseToolLayout, serializeToolLayout, toolsIn } from "../src/tool-layout.ts";

test("保存がなければ既定の場所に置き、壊れた値は捨てる", () => {
  assert.deepEqual(parseToolLayout(null).sides, { library: "left", outline: "right", notation: "bottom" });
  assert.deepEqual(parseToolLayout("{").sides, { library: "left", outline: "right", notation: "bottom" });
  const layout = parseToolLayout(JSON.stringify({ outline: "left", notation: "nowhere", splits: { left: 5 }, collapsed: { outline: true } }));
  assert.deepEqual(layout.sides, { library: "left", outline: "left", notation: "bottom" });
  assert.equal(layout.splits.left, 0.85);
  assert.equal(layout.collapsed.outline, true);
});

test("移した道具は移し先の末尾に付き、同じ場所なら変わらない", () => {
  const layout = parseToolLayout(null);
  assert.equal(moveTool(layout, "library", "left"), null);
  const moved = moveTool(moveTool(layout, "outline", "left")!, "notation", "left")!;
  assert.deepEqual(toolsIn(moved, "left"), ["library", "outline", "notation"].filter(name => moved.sides[name as "library"] === "left"));
  const swapped = moveTool(moveTool(layout, "outline", "left")!, "library", "right")!;
  assert.deepEqual(toolsIn(swapped, "left"), ["outline"]);
  assert.deepEqual(toolsIn(swapped, "right"), ["library"]);
});

test("2つ並んだときだけ折りたためて、両方開いているときだけ境目を出す", () => {
  const alone = arrange(parseToolLayout(null));
  assert.equal(alone.tools.library.shared, false);
  assert.equal(alone.splitters.left.present, false);
  let layout = moveTool(parseToolLayout(JSON.stringify({ splits: { left: 0.3 } })), "outline", "left")!;
  const both = arrange(layout);
  assert.equal(both.splitters.left.present, true);
  assert.deepEqual([both.tools.library.grow, both.tools.outline.grow], [0.3, 0.7]);
  layout = { ...layout, collapsed: { ...layout.collapsed, outline: true } };
  const one = arrange(layout);
  assert.equal(one.splitters.left.present, false);
  assert.equal(one.tools.outline.collapsed, true);
  assert.equal(one.tools.library.grow, 1);
  layout = { ...layout, sides: { ...layout.sides, outline: "right" } };
  assert.equal(arrange(layout).tools.outline.collapsed, false);
});

test("保存する値に並びは含めない", () => {
  const saved = JSON.parse(serializeToolLayout(parseToolLayout(null)));
  assert.deepEqual(Object.keys(saved).sort(), ["collapsed", "library", "notation", "outline", "splits"]);
});
