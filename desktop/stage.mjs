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

// dev が true のときは import.meta.env.DEV が有効なビルドにする(動作確認用のサンプルメモを含める)。
export function buildEditor(dev = false) {
  // pnpm 経由で実行されたときは npm_execpath が pnpm 自身(ネイティブ実行ファイル)を指すので、node を介さず直接起動する。
  execFileSync(process.env.npm_execpath || "pnpm", ["run", dev ? "build:dev" : "build"], { cwd: root, stdio: "inherit" });
}

// main.cjs が読む build-info.json を含むアプリのソースを appDir に置く。
export function stageApp(appDir, buildInfo) {
  mkdirSync(appDir, { recursive: true });
  for (const file of ["main.cjs", "preload.cjs", "notes.cjs", "settings-store.cjs", "wallpaper.cjs", "external-files.cjs"]) cpSync(path.join(here, file), path.join(appDir, file));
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
    name: manifest.name, productName: buildInfo.name, version: manifest.version, description: manifest.description,
    author: manifest.author, license: manifest.license, homepage: manifest.homepage, main: "main.cjs",
  }));
  writeFileSync(path.join(appDir, "build-info.json"), JSON.stringify(buildInfo));
}

// アプリに同梱するスキルとリファレンス資料を skillsDir 配下に組み立てる。
export function stageSkills(skillsDir) {
  const poemSkill = path.join(skillsDir, "poem");
  const refs = path.join(poemSkill, "references");
  const examples = path.join(refs, "examples");
  mkdirSync(examples, { recursive: true });
  cpSync(path.join(root, "skills", "poem"), poemSkill, { recursive: true });
  cpSync(path.join(web, "THEME.md"), path.join(refs, "theme.md"));
  cpSync(path.join(web, "examples", "theme.json"), path.join(examples, "theme.json"));
  return skillsDir;
}

// アプリに同梱する stdio MCP サーバーを単一 CJS ファイルへバンドルする。
export function stageMcp(mcpDir) {
  mkdirSync(mcpDir, { recursive: true });
  execFileSync(process.env.npm_execpath || "pnpm", [
    "exec", "rolldown", "desktop/mcp-server.mjs", "--platform", "node", "--format", "cjs",
    "--file", path.join(mcpDir, "server.cjs"),
  ], { cwd: root, stdio: "inherit" });
  return mcpDir;
}
