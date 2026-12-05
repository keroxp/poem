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

// package-lock.json で開発用でないパッケージの、node_modules からのパス(入れ子を含む)。
function runtimePackages(base, extra = []) {
  const lock = JSON.parse(readFileSync(path.join(base, "package-lock.json"), "utf8"));
  return Object.entries(lock.packages)
    .filter(([key, entry]) => key.startsWith("node_modules/") && (!entry.dev || extra.includes(key)))
    .map(([key]) => key)
    .sort();
}

// ライセンスファイルを同梱していないパッケージ(lazy-val など)は、MIT に限り package.json の作者で全文を補う。
function fallbackLicense(info) {
  const author = typeof info.author === "string" ? info.author : info.author?.name;
  if (info.license !== "MIT" || !author) throw new Error(`${info.name} のライセンスファイルが見つかりません`);
  return `Copyright (c) ${author}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;
}

// Poem 自身のライセンスと、アプリに入るパッケージのライセンス表示を dir に書き出す。
// 対象は、エディタのバンドルに入るパッケージ(web-editor の実行時の依存と、補助コードが入る Vite)と、
// メインプロセスが使う desktop の実行時の依存。
export function writeLicenses(dir) {
  mkdirSync(dir, { recursive: true });
  cpSync(path.join(root, "LICENSE"), path.join(dir, "LICENSE.txt"));
  const packages = [
    ...runtimePackages(web, ["node_modules/vite"]).map(key => [web, key]),
    ...runtimePackages(here).map(key => [here, key]),
  ];
  const seen = new Set();
  const sections = packages.flatMap(([base, key]) => {
    const directory = path.join(base, key);
    const info = JSON.parse(readFileSync(path.join(directory, "package.json"), "utf8"));
    const file = readdirSync(directory).find(name => /^(licen[cs]e|copying)(\.|$)/i.test(name));
    const text = file ? readFileSync(path.join(directory, file), "utf8").trim() : fallbackLicense(info);
    const heading = `${info.name} ${info.version} (${info.license})`;
    if (seen.has(heading)) return [];
    seen.add(heading);
    return [`${heading}\n${"-".repeat(72)}\n${text}\n`];
  });
  writeFileSync(path.join(dir, "THIRD_PARTY_NOTICES.txt"),
    `Poem には次のソフトウェアが含まれています。\nElectron と Chromium のライセンスは、アプリに同梱の LICENSE.electron.txt と LICENSES.chromium.html を参照してください。\n\n${sections.join("\n")}`);
}

// main.cjs が読む build-info.json を含むアプリのソースを appDir に置く。
export function stageApp(appDir, buildInfo) {
  mkdirSync(appDir, { recursive: true });
  for (const file of ["main.cjs", "preload.cjs", "notes.cjs", "wallpaper.cjs", "updater.cjs"]) cpSync(path.join(here, file), path.join(appDir, file));
  cpSync(path.join(web, "dist"), path.join(appDir, "renderer"), { recursive: true });
  writeFileSync(path.join(appDir, "package.json"), JSON.stringify({
    name: manifest.name, productName: buildInfo.name, version: manifest.version, description: manifest.description,
    author: manifest.author, homepage: manifest.homepage, license: manifest.license, main: "main.cjs",
    dependencies: manifest.dependencies,
  }));
  // メインプロセスが使う実行時の依存(electron-updater など)を、desktop/node_modules から写す。
  for (const key of runtimePackages(here)) {
    cpSync(path.join(here, key), path.join(appDir, key), { recursive: true, dereference: true });
  }
  writeFileSync(path.join(appDir, "build-info.json"), JSON.stringify(buildInfo));
}
