import assert from "node:assert/strict";
import test from "node:test";
import { integrationsViewState } from "../src/integrations-view.ts";
import { settingsState } from "../src/settings-view.ts";

test("選択中のタブだけ表示し、フォーカスの順にも入れる", () => {
  const state = settingsState("shortcuts", 3);
  assert.deepEqual(state.tabs.filter(tab => tab.selected).map(tab => [tab.name, tab.tabIndex]), [["shortcuts", 0]]);
  assert.ok(state.tabs.filter(tab => !tab.selected).every(tab => tab.tabIndex === -1));
  assert.deepEqual(
    [state.designHidden, state.windowHidden, state.shortcutsHidden, state.proofreadingHidden, state.integrationsHidden],
    [true, true, false, true, true],
  );
  assert.equal(state.session, 3);
  assert.equal(state.tabs[0]!.controls, "settings-panel-design");

  const intState = settingsState("integrations", 4);
  assert.equal(intState.integrationsHidden, false);
});

test("integrationsViewState は CLI インストール状態に応じたボタン表示とラベルを返す", () => {
  const notInstalled = integrationsViewState({
    available: true, installed: false, state: "not-installed",
    targetPath: "/usr/local/bin/poem", sourcePath: "/app/bin/poem", currentTarget: null,
  }, false);
  assert.equal(notInstalled.installLabel, "インストール");
  assert.equal(notInstalled.installDisabled, false);
  assert.equal(notInstalled.uninstallHidden, true);

  const installed = integrationsViewState({
    available: true, installed: true, state: "installed",
    targetPath: "/usr/local/bin/poem", sourcePath: "/app/bin/poem", currentTarget: "/app/bin/poem",
  }, false);
  assert.equal(installed.stateKind, "installed");
  assert.equal(installed.installHidden, true);
  assert.equal(installed.uninstallHidden, false);
  assert.equal(installed.uninstallDisabled, false);

  const otherPoem = integrationsViewState({
    available: true, installed: false, state: "other-poem",
    targetPath: "/usr/local/bin/poem", sourcePath: "/app/bin/poem", currentTarget: "/other/bin/poem",
  }, false);
  assert.equal(otherPoem.installLabel, "この Poem に更新");
  assert.equal(otherPoem.installDisabled, false);
  assert.equal(otherPoem.uninstallHidden, false);
  assert.equal(otherPoem.currentTargetHidden, false);

  const conflict = integrationsViewState({
    available: true, installed: false, state: "conflict",
    targetPath: "/usr/local/bin/poem", sourcePath: "/app/bin/poem", currentTarget: "/usr/bin/true",
    reason: "別のコマンドが存在します",
  }, false);
  assert.equal(conflict.installDisabled, true);
  assert.equal(conflict.uninstallHidden, true);
  assert.equal(conflict.failed, true);

  // status === null / unavailable / busy 時のボタン無効化
  const loading = integrationsViewState(null, true);
  assert.equal(loading.installHidden, true);
  assert.equal(loading.uninstallHidden, true);

  const unavailable = integrationsViewState({
    available: false, installed: false, state: "unavailable",
    targetPath: "/usr/local/bin/poem", sourcePath: "", currentTarget: null, reason: "非対応",
  }, false);
  assert.equal(unavailable.installDisabled, true);
  assert.equal(unavailable.uninstallHidden, true);

  const busyInstalling = integrationsViewState({
    available: true, installed: false, state: "not-installed",
    targetPath: "/usr/local/bin/poem", sourcePath: "/app/bin/poem", currentTarget: null,
  }, true);
  assert.equal(busyInstalling.installDisabled, true);
});
