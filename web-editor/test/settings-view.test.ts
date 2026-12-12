import assert from "node:assert/strict";
import test from "node:test";
import { createBridge } from "../src/panel-bridge.ts";
import { settingsState } from "../src/settings-view.ts";

test("選択中のタブだけ表示し、フォーカスの順にも入れる", () => {
  const state = settingsState("shortcuts", 3);
  assert.deepEqual(state.tabs.filter(tab => tab.selected).map(tab => [tab.name, tab.tabIndex]), [["shortcuts", 0]]);
  assert.ok(state.tabs.filter(tab => !tab.selected).every(tab => tab.tabIndex === -1));
  assert.deepEqual([state.designHidden, state.windowHidden, state.shortcutsHidden, state.proofreadingHidden], [true, true, false, true]);
  assert.equal(state.session, 3);
  assert.equal(state.tabs[0]!.controls, "settings-panel-design");
});

test("画面が載る前に書いた状態は、載った時点でまとめて流し込み、以降は直接書く", () => {
  const bridge = createBridge({ a: 1, b: "x" });
  bridge.sync({ a: 2 });
  bridge.sync({ b: "y" });
  const received: object[] = [];
  bridge.attach({ sync: next => received.push(next) });
  assert.deepEqual(received, [{ a: 2, b: "y" }]);
  bridge.sync({ a: 3 });
  assert.deepEqual(received.at(-1), { a: 3 });
  assert.deepEqual(bridge.state, { a: 3, b: "y" });
});
