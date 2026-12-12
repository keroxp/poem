import assert from "node:assert/strict";
import test from "node:test";
import { settingsState } from "../src/settings-view.ts";

test("選択中のタブだけ表示し、フォーカスの順にも入れる", () => {
  const state = settingsState("shortcuts", 3);
  assert.deepEqual(state.tabs.filter(tab => tab.selected).map(tab => [tab.name, tab.tabIndex]), [["shortcuts", 0]]);
  assert.ok(state.tabs.filter(tab => !tab.selected).every(tab => tab.tabIndex === -1));
  assert.deepEqual([state.designHidden, state.windowHidden, state.shortcutsHidden, state.proofreadingHidden], [true, true, false, true]);
  assert.equal(state.session, 3);
  assert.equal(state.tabs[0]!.controls, "settings-panel-design");
});
