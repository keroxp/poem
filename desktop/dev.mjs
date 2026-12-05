// 開発用ランチャー。Viteの開発サーバーを起動し、それを読み込むElectronを起動する。
// - エディタ(web-editor)の変更: ViteのHMRがウィンドウに反映する(再読み込みも自動)。
// - desktop/ のメインプロセス・preloadの変更: Electronを再起動する。
// 使い方: npm --prefix desktop run dev [-- --background]
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { watch, realpathSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import electron from "electron";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = realpathSync(path.join(here, ".."));
const web = path.join(root, "web-editor");
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();

const worktreeId = createHash("sha256").update(root).digest("hex").slice(0, 16);
const ref = git("rev-parse", "--abbrev-ref", "HEAD");
const build = {
  // 通常版や、パッケージしたワークツリー版の保存先とは分ける。
  name: `Poem Dev [${worktreeId.slice(0, 4)}]`,
  worktreeId: `dev-${worktreeId}`,
  branch: ref === "HEAD" ? "detached HEAD" : ref,
  commit: git("rev-parse", "--short=12", "HEAD"),
  dirty: Boolean(git("status", "--porcelain")),
};

const freePort = () => new Promise((resolve, reject) => {
  const server = net.createServer().unref().on("error", reject);
  server.listen(0, "127.0.0.1", () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});

const port = await freePort();
const url = `http://127.0.0.1:${port}/`;
const vite = spawn(path.join(web, "node_modules", ".bin", "vite"),
  ["--host", "127.0.0.1", "--port", String(port), "--strictPort"], { cwd: web, stdio: "inherit" });
vite.on("exit", code => { if (!stopping) { console.error(`vite が終了しました (${code})`); stop(1); } });

for (let attempt = 0; ; attempt++) {
  try { if ((await fetch(url)).ok) break; } catch {}
  if (attempt > 100) throw new Error("Vite の開発サーバーが起動しません");
  await new Promise(resolve => setTimeout(resolve, 100));
}

let app;
let stopping = false;
let restarting = false;
const extra = process.argv.slice(2);

function launch() {
  app = spawn(electron, [path.join(here, "main.cjs"), ...extra], {
    stdio: "inherit",
    env: { ...process.env, VITE_DEV_SERVER_URL: url, POEM_DEV_BUILD: JSON.stringify(build) },
  });
  app.on("exit", () => {
    if (restarting) { restarting = false; launch(); }
    else if (!stopping) stop(0);
  });
}

function stop(code) {
  stopping = true;
  app?.kill();
  vite.kill();
  process.exit(code);
}

let timer;
for (const file of ["main.cjs", "preload.cjs", "notes.cjs", "updater.cjs"]) {
  watch(path.join(here, file), () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (stopping || restarting) return;
      console.log(`[dev] ${file} が変わったため Electron を再起動します`);
      restarting = true;
      app.kill();
    }, 150);
  });
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

console.log(`[dev] ${url} を読み込みます (${build.name}, ${build.branch})`);
launch();
