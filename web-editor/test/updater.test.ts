import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import updaterModule from "../../desktop/updater.cjs";

const { createUpdater } = updaterModule;
const tick = () => new Promise(resolve => setImmediate(resolve));

// electron-updater の autoUpdater と、ダイアログの代わり。responses の順に、押したボタンの番号を返す。
function setup({ responses = [] as number[], platform = "win32", result = {} as unknown } = {}) {
  const autoUpdater = Object.assign(new EventEmitter(), {
    checks: 0, downloads: 0, installs: 0,
    checkForUpdates() { this.checks++; return Promise.resolve(result); },
    downloadUpdate() { this.downloads++; return Promise.resolve([]); },
    quitAndInstall() { this.installs++; },
  });
  const nativeUpdater = platform === "darwin" ? new EventEmitter() : undefined;
  const messages: string[] = [];
  const dialog = {
    showMessageBox(options: { message: string }) {
      messages.push(options.message);
      return Promise.resolve({ response: responses.shift() ?? 1 });
    },
  };
  const calls = { install: 0, failed: 0 };
  const updater = createUpdater({
    window: () => undefined, autoUpdater, dialog, nativeUpdater, platform, version: () => "1.0.0",
    install: () => { calls.install++; },
    onInstallFailed: () => { calls.failed++; },
  });
  return { updater, autoUpdater, nativeUpdater, messages, calls };
}

test("a postponed version is not offered again by automatic checks, but is by manual ones", async () => {
  const { updater, autoUpdater, messages } = setup({ responses: [1, 1] });
  await updater.check();
  autoUpdater.emit("update-available", { version: "1.1.0" });
  await tick();
  assert.equal(updater.state, "idle");
  await updater.check();
  autoUpdater.emit("update-available", { version: "1.1.0" });
  await tick();
  assert.equal(messages.length, 1);
  await updater.check(true);
  autoUpdater.emit("update-available", { version: "1.1.0" });
  await tick();
  assert.deepEqual(messages, ["Poem 1.1.0 が利用できます", "Poem 1.1.0 が利用できます"]);
  assert.equal(autoUpdater.downloads, 0);
});

test("a failed download is reported and can be retried", async () => {
  const { updater, autoUpdater, messages } = setup({ responses: [0] });
  await updater.check();
  autoUpdater.emit("update-available", { version: "1.1.0" });
  await tick();
  assert.equal(updater.state, "downloading");
  autoUpdater.emit("error", new Error("offline"));
  await tick();
  assert.equal(updater.state, "idle");
  assert.equal(messages.at(-1), "アップデートをダウンロードできませんでした");
  await updater.check();
  assert.equal(autoUpdater.checks, 2);
});

test("automatic check failures are silent and manual ones are reported", async () => {
  const { updater, autoUpdater, messages } = setup();
  await updater.check();
  autoUpdater.emit("error", new Error("offline"));
  assert.deepEqual(messages, []);
  await updater.check(true);
  autoUpdater.emit("error", new Error("offline"));
  await tick();
  assert.deepEqual(messages, ["アップデートを確認できませんでした"]);
  assert.equal(updater.state, "idle");
});

test("a check that returns nothing does not stay in the checking state", async () => {
  const { updater, messages } = setup({ result: null });
  await updater.check(true);
  assert.equal(updater.state, "idle");
  assert.deepEqual(messages, ["この環境では自動更新を使えません"]);
});

test("on macOS the restart is offered only after Squirrel has the update", async () => {
  const { updater, autoUpdater, nativeUpdater, messages, calls } = setup({ platform: "darwin", responses: [0, 0] });
  await updater.check();
  autoUpdater.emit("update-available", { version: "1.1.0" });
  await tick();
  autoUpdater.emit("update-downloaded", { version: "1.1.0" });
  await tick();
  assert.equal(messages.length, 1);
  nativeUpdater!.emit("update-downloaded");
  await tick();
  assert.equal(messages.at(-1), "Poem 1.1.0 の準備ができました");
  assert.equal(calls.install, 1);
  assert.equal(updater.state, "installing");
});

test("an install that does not quit is undone and reported", async () => {
  const { updater, autoUpdater, messages, calls } = setup({ responses: [0, 0] });
  await updater.check();
  autoUpdater.emit("update-available", { version: "1.1.0" });
  await tick();
  autoUpdater.emit("update-downloaded", { version: "1.1.0" });
  await tick();
  assert.equal(updater.state, "installing");
  updater.quitAndInstall();
  assert.equal(autoUpdater.installs, 1);
  autoUpdater.emit("error", new Error("installer missing"));
  await tick();
  assert.equal(calls.failed, 1);
  assert.equal(updater.state, "idle");
  assert.equal(messages.at(-1), "アップデートを入れられませんでした");
  // 同じ失敗を二度知らせない(アプリ側の時間切れと重なっても)。
  updater.installFailed(new Error("timeout"));
  assert.equal(calls.failed, 1);
});

test("cancelling the quit keeps the downloaded update for another restart", async () => {
  const { updater, autoUpdater, calls } = setup({ responses: [0, 0, 0] });
  await updater.check();
  autoUpdater.emit("update-available", { version: "1.1.0" });
  await tick();
  autoUpdater.emit("update-downloaded", { version: "1.1.0" });
  await tick();
  updater.cancelInstall();
  assert.equal(updater.state, "downloaded");
  await updater.check(true);
  await tick();
  assert.equal(calls.install, 2);
});
