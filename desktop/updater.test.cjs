const { test } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { setImmediate } = require("node:timers/promises");
const { createUpdater, hasTeamSignature } = require("./updater.cjs");

test("配布設定があってもアドホック署名や署名情報の取得失敗時は更新しない", () => {
  const signed = "Signature size=9048\nTeamIdentifier=ABCDE12345\n";
  assert.equal(hasTeamSignature("Poem", () => ({ status: 0, stderr: signed })), true);
  assert.equal(hasTeamSignature("Poem", () => ({ status: 0, stderr: "Signature=adhoc\nTeamIdentifier=not set\n" })), false);
  assert.equal(hasTeamSignature("Poem", () => ({ status: 1, stderr: signed })), false);
  assert.equal(hasTeamSignature("Poem", () => ({ status: null })), false);
});

function setup(t) {
  const autoUpdater = new EventEmitter();
  const nativeUpdater = new EventEmitter();
  const notify = t.mock.fn();
  const install = t.mock.fn();
  const onInstallFailed = t.mock.fn();
  autoUpdater.checkForUpdates = t.mock.fn(async () => ({
    isUpdateAvailable: true, updateInfo: { version: "0.3.0" },
  }));
  autoUpdater.downloadUpdate = t.mock.fn(async () => autoUpdater.emit("update-downloaded"));
  autoUpdater.quitAndInstall = t.mock.fn();
  const updater = createUpdater({
    notify, install, onInstallFailed, autoUpdater, nativeUpdater,
  });
  return { updater, autoUpdater, nativeUpdater, notify, install, onInstallFailed };
}

test("確認だけでは取得しない。重複操作や古いボタンの操作を無視する", async t => {
  const { updater, autoUpdater, notify } = setup(t);
  assert.equal(autoUpdater.autoDownload, false);
  assert.equal(autoUpdater.autoInstallOnAppQuit, true);
  await Promise.all([updater.check(), updater.check()]);
  assert.equal(autoUpdater.checkForUpdates.mock.callCount(), 1);
  assert.deepEqual(notify.mock.calls[0].arguments[0], { phase: "available", version: "0.3.0" });
  assert.equal(autoUpdater.downloadUpdate.mock.callCount(), 0);
  await Promise.all([updater.act("available"), updater.act("available")]);
  assert.equal(autoUpdater.downloadUpdate.mock.callCount(), 1);
  updater.act("ready");
  assert.equal(updater.status.phase, "downloading");
});

test("署名検証後も再起動を待ち、保存中止後は再取得せず再試行できる", async t => {
  const { updater, autoUpdater, nativeUpdater, install } = setup(t);
  await updater.check();
  await updater.act("available");
  nativeUpdater.emit("update-downloaded");
  assert.equal(updater.status.phase, "ready");
  assert.equal(install.mock.callCount(), 0);
  updater.act("ready");
  assert.equal(install.mock.callCount(), 1);
  assert.equal(autoUpdater.quitAndInstall.mock.callCount(), 0);
  updater.cancelInstall();
  assert.equal(updater.status.phase, "ready");
  updater.act("ready");
  assert.equal(install.mock.callCount(), 2);
  assert.equal(autoUpdater.downloadUpdate.mock.callCount(), 1);
});

test("終了が始まらなければ保存確認を復元し、再起動を再試行できる", async t => {
  t.mock.method(console, "error", () => {});
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { updater, nativeUpdater, onInstallFailed, autoUpdater } = setup(t);
  await updater.check();
  await updater.act("available");
  nativeUpdater.emit("update-downloaded");
  updater.act("ready");
  updater.quitAndInstall();
  assert.equal(autoUpdater.quitAndInstall.mock.callCount(), 1);
  t.mock.timers.tick(30_000);
  assert.equal(onInstallFailed.mock.callCount(), 1);
  assert.equal(updater.status.phase, "restartFailed");
  updater.act("restartFailed");
  assert.equal(updater.installing, true);
});

test("確認だけではアイコンを出さず、署名検証に失敗した更新は再試行できる", async t => {
  t.mock.method(console, "error", () => {});
  const { updater, autoUpdater, notify, install } = setup(t);
  const check = autoUpdater.checkForUpdates;
  autoUpdater.checkForUpdates = async () => { throw new Error("offline"); };
  await updater.check();
  assert.equal(notify.mock.callCount(), 0);
  autoUpdater.checkForUpdates = check;
  await updater.check();
  autoUpdater.checkForUpdates = async () => { throw new Error("offline"); };
  await updater.check();
  assert.equal(updater.status.phase, "available");
  await updater.act("available");
  autoUpdater.emit("error", new Error("signature"));
  assert.equal(updater.status.phase, "downloadFailed");
  assert.equal(install.mock.callCount(), 0);
  await updater.act("downloadFailed");
  assert.equal(autoUpdater.downloadUpdate.mock.callCount(), 2);
});

test("起動10秒後と6時間ごとに確認し、更新がなくなったらすぐに非表示にする", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const { updater, autoUpdater, notify } = setup(t);
  autoUpdater.checkForUpdates = t.mock.fn(async () => ({ isUpdateAvailable: false }));
  updater.start();
  t.mock.timers.tick(9999);
  assert.equal(autoUpdater.checkForUpdates.mock.callCount(), 0);
  t.mock.timers.tick(1);
  await setImmediate();
  assert.equal(autoUpdater.checkForUpdates.mock.callCount(), 1);
  t.mock.timers.tick(6 * 60 * 60 * 1000);
  await setImmediate();
  assert.equal(autoUpdater.checkForUpdates.mock.callCount(), 2);
  assert.equal(notify.mock.callCount(), 0);
  autoUpdater.checkForUpdates = async () => ({ isUpdateAvailable: true, updateInfo: { version: "0.3.0" } });
  await updater.check();
  assert.equal(updater.status.phase, "available");
  autoUpdater.checkForUpdates = async () => ({ isUpdateAvailable: false });
  await updater.check();
  assert.deepEqual(notify.mock.calls.at(-1).arguments[0], { phase: "idle", version: "" });
  assert.equal(updater.status.phase, "idle");
});
