// ローカルビルド(package.mjs)とリリースビルド(release.mjs)で共通の、アプリ本体の組み立て。
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const here = path.dirname(fileURLToPath(import.meta.url));
export const root = realpathSync(path.join(here, ".."));
export const web = path.join(root, "web-editor");
export const manifest = JSON.parse(readFileSync(path.join(here, "package.json"), "utf8"));
export const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();

export function buildEditor() {
  execFileSync(process.execPath, [process.env.npm_execpath, "--prefix", web, "run", "build"], { stdio: "inherit" });
}

// Poem 自身のライセンスと、エディタのバンドルに入るパッケージのライセンス表示を dir に書き出す。
// 対象は web-editor の package-lock.json で開発用でないパッケージと、バンドルに補助コードが入る Vite。
export function writeLicenses(dir) {
  mkdirSync(dir, { recursive: true });
  cpSync(path.join(root, "LICENSE"), path.join(dir, "LICENSE.txt"));
  const lock = JSON.parse(readFileSync(path.join(web, "package-lock.json"), "utf8"));
  const packages = Object.entries(lock.packages)
    .filter(([key, entry]) => key.startsWith("node_modules/") && (!entry.dev || key === "node_modules/vite"))
    .map(([key]) => key)
    .sort();
  const sections = packages.map(key => {
    const directory = path.join(web, key);
    const info = JSON.parse(readFileSync(path.join(directory, "package.json"), "utf8"));
    const file = readdirSync(directory).find(name => /^(licen[cs]e|copying)(\.|$)/i.test(name));
    if (!file) throw new Error(`${info.name} のライセンスファイルが見つかりません`);
    const text = readFileSync(path.join(directory, file), "utf8").trim();
    return `${info.name} ${info.version} (${info.license})\n${"-".repeat(72)}\n${text}\n`;
  });
  writeFileSync(path.join(dir, "THIRD_PARTY_NOTICES.txt"),
    `Poem には次のソフトウェアが含まれています。\nElectron と Chromium のライセンスは、アプリに同梱の LICENSE.electron.txt と LICENSES.chromium.html を参照してください。\n\n${sections.join("\n")}`);
}

// main.cjs が読む build-info.json を含むアプリのソースを appDir に置く。
export function stageApp(appDir, buildInfo) {
  mkdirSync(appDir, { recursive: true });
  for (const file of ["main.cjs", "preload.cjs", "notes.cjs", "wallpaper.cjs"]) cpSync(path.join(here, file), path.join(appDir, file));
  cpSync(path.join(web, "dist"), path.join(appDir, "renderer"), { recursive: true });
  writeFileSync(path.join(appDir, "package.json"), JSON.stringify({
    name: manifest.name, productName: buildInfo.name, version: manifest.version, description: manifest.description,
    author: manifest.author, homepage: manifest.homepage, license: manifest.license, main: "main.cjs",
  }));
  writeFileSync(path.join(appDir, "build-info.json"), JSON.stringify(buildInfo));
}
