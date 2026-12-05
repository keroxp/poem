// 配布版の自動更新。GitHub Releases に新しい版があれば知らせ、了承されたらダウンロードする。
// ダウンロードが済んだら再起動を勧め、あとでを選ばれたら次の終了時に入れ替える。

const firstCheckDelay = 10 * 1000;
const checkInterval = 6 * 60 * 60 * 1000;

// window(): ダイアログの親にするウィンドウ(なければ undefined)。
// install(): メモの保存を済ませてから quitAndInstall() を呼ぶ、アプリ側の終了処理。
// onInstallFailed(): 入れ替えのための終了が起きなかったとき、アプリ側の終了の準備を元に戻す。
// configPath: 動作確認用の更新の設定ファイル(app-update.yml と同じ形式)。
// electron・electron-updater の部品は、テストのために差し替えられる。
function createUpdater({
  window, install, onInstallFailed = () => {}, configPath,
  autoUpdater = require("electron-updater").autoUpdater,
  dialog = require("electron").dialog,
  version = () => require("electron").app.getVersion(),
  platform = process.platform,
  // macOS では Squirrel.Mac が更新を取り込み終えるまで、入れ替えられない。
  nativeUpdater = platform === "darwin" ? require("electron").autoUpdater : undefined,
}) {
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  if (configPath) {
    autoUpdater.forceDevUpdateConfig = true;
    autoUpdater.updateConfigPath = configPath;
  }

  // idle → checking → (available →) downloading → downloaded → installing
  let state = "idle";
  let manual = false;
  let downloaded;
  let nativeReady = !nativeUpdater;
  // 「あとで」を選んだ版。起動している間は、自動の確認では再び尋ねない。
  const postponed = new Set();

  const show = options => {
    const parent = window();
    return parent ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options);
  };
  const ready = () => state === "downloaded" && nativeReady;

  async function offerRestart() {
    const { response } = await show({
      type: "info",
      message: `Poem ${downloaded.version} の準備ができました`,
      detail: "再起動すると更新されます。「あとで」を選ぶと、次に終了したときに更新されます。",
      buttons: ["再起動して更新", "あとで"],
      defaultId: 0,
      cancelId: 1,
    });
    if (response !== 0 || !ready()) return;
    state = "installing";
    install();
  }

  // 入れ替えに失敗した。ダウンロードからやり直せるように戻し、アプリ側の終了の準備も戻す。
  function installFailed(error) {
    if (state !== "installing") return;
    console.error("Update install failed", error);
    state = "idle";
    downloaded = undefined;
    nativeReady = !nativeUpdater;
    onInstallFailed();
    show({
      type: "warning",
      message: "アップデートを入れられませんでした",
      detail: error?.message ?? String(error),
      buttons: ["OK"],
    });
  }

  autoUpdater.on("update-available", async info => {
    const asked = manual;
    manual = false;
    if (!asked && postponed.has(info.version)) {
      state = "idle";
      return;
    }
    state = "available";
    const { response } = await show({
      type: "info",
      message: `Poem ${info.version} が利用できます`,
      detail: `現在のバージョンは ${version()} です。ダウンロードしますか？`,
      buttons: ["ダウンロード", "あとで"],
      defaultId: 0,
      cancelId: 1,
    });
    if (response !== 0) {
      postponed.add(info.version);
      state = "idle";
      return;
    }
    state = "downloading";
    // 失敗は error イベントで知らせる。
    autoUpdater.downloadUpdate().catch(() => {});
  });

  autoUpdater.on("update-not-available", () => {
    state = "idle";
    if (!manual) return;
    manual = false;
    show({ type: "info", message: "Poem は最新のバージョンです", detail: `バージョン ${version()}`, buttons: ["OK"] });
  });

  autoUpdater.on("update-downloaded", info => {
    state = "downloaded";
    downloaded = info;
    if (nativeReady) offerRestart();
  });

  nativeUpdater?.on("update-downloaded", () => {
    nativeReady = true;
    if (state === "downloaded") offerRestart();
  });

  autoUpdater.on("error", error => {
    if (state === "installing") {
      installFailed(error);
      return;
    }
    console.error("Update failed", error);
    // Squirrel.Mac が取り込めなかったときは、ダウンロードの失敗として知らせる。
    const failed = state === "downloading" || (state === "downloaded" && !nativeReady) ? "ダウンロード"
      : manual ? "確認" : undefined;
    manual = false;
    if (failed === "ダウンロード") {
      downloaded = undefined;
      nativeReady = !nativeUpdater;
    }
    if (!ready()) state = "idle";
    // 自動の確認の失敗(オフラインなど)は知らせない。
    if (!failed) return;
    show({
      type: "warning",
      message: `アップデートを${failed}できませんでした`,
      detail: error?.message ?? String(error),
      buttons: ["OK"],
    });
  });

  function check(user = false) {
    if (ready()) {
      if (user) offerRestart();
      return;
    }
    if (state !== "idle") {
      if (user) show({ type: "info", message: "アップデートを確認・ダウンロードしています", buttons: ["OK"] });
      return;
    }
    state = "checking";
    manual = user;
    // 失敗は error イベントで知らせる。更新できない環境(AppImage 以外の Linux など)では null が返る。
    return autoUpdater.checkForUpdates().then(result => {
      if (result || state !== "checking") return;
      state = "idle";
      if (manual) show({ type: "info", message: "この環境では自動更新を使えません", buttons: ["OK"] });
      manual = false;
    }, () => {});
  }

  return {
    check,
    start() {
      setTimeout(check, firstCheckDelay);
      setInterval(check, checkInterval);
    },
    quitAndInstall() {
      try {
        autoUpdater.quitAndInstall();
      } catch (error) {
        installFailed(error);
      }
    },
    installFailed,
    // アプリ側が終了をやめた(保存できなかった)。もう一度「再起動して更新」を選べるようにする。
    cancelInstall() {
      if (state === "installing") state = "downloaded";
    },
    get state() { return state; },
  };
}

module.exports = { createUpdater };
