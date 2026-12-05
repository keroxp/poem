// Electron のメインプロセスが使う保存処理(CommonJS)。テストでだけ読み込む。
declare module "*/notes.cjs" {
  const storage: any;
  export default storage;
}

// 配布版の自動更新(CommonJS)。テストでは electron・electron-updater の部品を差し替えて読み込む。
declare module "*/updater.cjs" {
  const updater: any;
  export default updater;
}
