const { spawnSync } = require("node:child_process");

// 配布ツールの --adhoc でも app-update.yml は生成される。
// Team ID を持たない署名では Squirrel.Mac が配布版に更新できない。
function hasTeamSignature(executable, run = spawnSync) {
  const result = run("/usr/bin/codesign", ["-dv", executable], { encoding: "utf8", timeout: 2000 });
  return result.status === 0 && /^TeamIdentifier=[A-Z0-9]{10}$/m.test(result.stderr);
}

// macOS 配布版。確認と ZIP の取得、再起動はそれぞれ別の操作にする。
function createUpdater({
  notify, install, onInstallFailed,
  autoUpdater = require("electron-updater").autoUpdater,
  nativeUpdater = require("electron").autoUpdater,
}) {
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;

  let status = { phase: "idle", version: "" };
  let checking = false;
  let timer;

  function set(phase, version = status.version) {
    if (phase === status.phase && version === status.version) return;
    clearTimeout(timer);
    status = { phase, version };
    notify(status);
  }

  function failed(error) {
    console.error("Update failed", error);
    if (status.phase === "installing") {
      onInstallFailed();
      set("restartFailed");
    } else if (status.phase === "downloading") {
      set("downloadFailed");
    }
  }

  // electron-updater の update-downloaded は ZIP 取得時点。署名検証を終えた
  // Squirrel.Mac からの通知を待って、再起動ボタンを有効にする。
  nativeUpdater.on("update-downloaded", () => {
    if (status.phase === "downloading") set("ready");
  });
  autoUpdater.on("error", failed);

  async function check() {
    if (checking || !["idle", "available", "downloadFailed"].includes(status.phase)) return;
    checking = true;
    try {
      const result = await autoUpdater.checkForUpdates();
      if (result?.isUpdateAvailable) set("available", result.updateInfo.version);
      else set("idle", "");
    } catch {
      // error イベントで記録する。オフラインでも、すでに提示した更新は隠さない。
    } finally {
      checking = false;
    }
  }

  function act(phase) {
    // 二重クリックや、表示の切り替わりと入れ違った操作を無視する。
    if (checking || phase !== status.phase) return;
    if (phase === "available" || phase === "downloadFailed") {
      set("downloading");
      return autoUpdater.downloadUpdate().catch(error => {
        if (status.phase === "downloading") failed(error);
      });
    }
    if (phase === "ready" || phase === "restartFailed") {
      set("installing");
      install();
    }
  }

  return {
    check, act,
    get status() { return status; },
    start() {
      setTimeout(check, 10_000);
      setInterval(check, 6 * 60 * 60 * 1000);
    },
    get installing() { return status.phase === "installing"; },
    cancelInstall() {
      if (status.phase === "installing") set("ready");
    },
    // 保存処理を経た後、終了が始まらない場合は保存確認を復元する。
    quitAndInstall() {
      timer = setTimeout(() => failed(new Error("アプリが終了しませんでした")), 30_000);
      try {
        autoUpdater.quitAndInstall();
      } catch (error) {
        failed(error);
      }
    },
  };
}

module.exports = { createUpdater, hasTeamSignature };
