// Electron のメインプロセスが使う保存処理(CommonJS)。テストでだけ読み込む。
declare module "*/notes.cjs" {
  const storage: any;
  export default storage;
}
