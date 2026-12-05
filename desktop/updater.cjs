// 配布版の自動更新。GitHub Releases に新しい版があれば知らせ、了承されたらダウンロードする。
// ダウンロードが済んだら再起動を勧め、あとでを選ばれたら次の終了時に入れ替える。
const { app, dialog } = require("electron");

const firstCheckDelay = 10 * 1000;
const checkInterval = 6 * 60 * 60 * 1000;

// window(): ダイアログの親にするウィンドウ(なければ undefined)。
// install(): 保存を済ませてから quitAndInstall() を呼ぶ、アプリ側の終了処理。
function createUpdater({ window, install, configPath }) {
  const { autoUpdater } = require("electron-updater");
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  if (configPath) {
    // 動作確認用: 指定した設定ファイル(dev-app-update.yml と同じ形式)で、パッケージ前でも確認する。
    autoUpdater.forceDevUpdateConfig = true;
    autoUpdater.updateConfigPath = configPath;
  }

  // idle → checking → (available →) downloading → downloaded
  let state = "idle";
  let manual = false;
  let downloaded;
  // 「あとで」を選んだ版。起動している間は、自動の確認では再び尋ねない。
  const postponed = new Set();

  const show = options => {
    const parent = window();
    return parent ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options);
  };

  async function offerRestart() {
    const { response } = await show({
      type: "info",
      message: `Poem ${downloaded.version} の準備ができました`,
      detail: "再起動すると更新されます。「あとで」を選ぶと、次に終了したときに更新されます。",
      buttons: ["再起動して更新", "あとで"],
      defaultId: 0,
      cancelId: 1,
    });
    if (response === 0) install();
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
      detail: `現在のバージョンは ${app.getVersion()} です。ダウンロードしますか？`,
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
    show({ type: "info", message: "Poem は最新のバージョンです", detail: `バージョン ${app.getVersion()}`, buttons: ["OK"] });
  });

  autoUpdater.on("update-downloaded", info => {
    state = "downloaded";
    downloaded = info;
    offerRestart();
  });

  autoUpdater.on("error", error => {
    console.error("Update failed", error);
    const failed = state === "downloading" ? "ダウンロード" : manual ? "確認" : undefined;
    manual = false;
    if (state !== "downloaded") state = "idle";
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
    if (state === "downloaded") {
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
    autoUpdater.checkForUpdates().then(result => {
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
    quitAndInstall: () => autoUpdater.quitAndInstall(),
  };
}

module.exports = { createUpdater };
