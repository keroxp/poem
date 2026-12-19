// ローカルビルド(package.mjs)と配布用ビルドで共通の、アプリ本体の組み立て。
// 配布用ビルドはリポジトリの外から buildEditor・stageApp・git・manifest・here を使うので、名前を変えないこと。
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const here = path.dirname(fileURLToPath(import.meta.url));
export const root = realpathSync(path.join(here, ".."));
export const web = path.join(root, "web-editor");
export const manifest = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
export const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();

// アプリの版は package.json ではなく git のタグで決める(配布用ビルドはタグから別に与える)。
// HEAD がタグ v<版> を指していればその版、そうでなければ最新のタグに -dev を付けた版。
export function appVersion() {
  const describe = (...args) => {
    try {
      return execFileSync("git", ["describe", "--tags", "--match", "v*", ...args], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    } catch {
      return undefined;
    }
  };
  const exact = describe("--exact-match", "HEAD");
  if (exact) return exact.slice(1);
  const latest = describe("--abbrev=0");
  return `${latest ? latest.slice(1) : "0.0.0"}-dev`;
}

// dev が true のときは import.meta.env.DEV が有効なビルドにする(動作確認用のサンプルメモを含める)。
export function buildEditor(dev = false) {
  // pnpm 経由で実行されたときは npm_execpath が pnpm 自身(ネイティブ実行ファイル)を指すので、node を介さず直接起動する。
  execFileSync(process.env.npm_execpath || "pnpm", ["run", dev ? "build:dev" : "build"], { cwd: root, stdio: "inherit" });
}

// main.cjs が読む build-info.json を含むアプリのソースを appDir に置く。
export function stageApp(appDir, buildInfo) {
  mkdirSync(appDir, { recursive: true });
  for (const file of ["main.cjs", "preload.cjs", "notes.cjs", "cli-server.cjs", "cli-install.cjs", "wallpaper.cjs", "external-files.cjs"]) cpSync(path.join(here, file), path.join(appDir, file));
  // 配布ツールは別のリポジトリから同期的に stageApp を呼ぶ。
  // pnpm のリンクを持ち出さず、メインプロセス用の依存だけをまとめる。
  if (process.platform === "darwin" && !buildInfo.worktreeId) {
    execFileSync(process.env.npm_execpath || "pnpm", [
      "exec", "rolldown", "desktop/updater.cjs", "--platform", "node", "--format", "cjs",
      "--external", "electron", "--file", path.join(appDir, "updater.cjs"),
    ], { cwd: root, stdio: "inherit" });
  }
  cpSync(path.join(web, "dist"), path.join(appDir, "renderer"), { recursive: true });
  writeFileSync(path.join(appDir, "package.json"), JSON.stringify({
    name: manifest.name, productName: buildInfo.name, version: appVersion(), description: manifest.description,
    author: manifest.author, license: manifest.license, homepage: manifest.homepage, main: "main.cjs",
  }));
  writeFileSync(path.join(appDir, "build-info.json"), JSON.stringify(buildInfo));
}

// アプリに同梱する CLI 本体（poem.cjs）とラッパー（bin/poem, bin/poem.cmd）を組み立てる。
export function stageCli(stagingDir) {
  const cliDir = path.join(stagingDir, "cli");
  const binDir = path.join(stagingDir, "bin");
  mkdirSync(cliDir, { recursive: true });
  mkdirSync(binDir, { recursive: true });
  execFileSync(process.env.npm_execpath || "pnpm", [
    "exec", "rolldown", "desktop/cli.mjs", "--platform", "node", "--format", "cjs",
    "--file", path.join(cliDir, "poem.cjs"),
    // CLI は実行時に git を使えないので、版はビルド時に埋め込む。
    "--transform.define", `__POEM_VERSION__:${JSON.stringify(appVersion())}`,
  ], { cwd: root, stdio: "inherit" });
  cpSync(path.join(here, "bin"), binDir, { recursive: true });
  return [cliDir, binDir];
}
