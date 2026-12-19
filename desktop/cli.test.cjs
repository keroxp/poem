const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFile, execFileSync } = require("node:child_process");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { CliServer } = require("./cli-server.cjs");

const root = path.resolve(__dirname, "..");

function runNode(script, args, extraEnv = {}) {
  return new Promise(resolve => {
    execFile(process.execPath, [script, ...args], { encoding: "utf8", env: { ...process.env, ...extraEnv } }, (error, stdout, stderr) => {
      resolve({ status: error ? (typeof error.code === "number" ? error.code : 1) : 0, stdout, stderr });
    });
  });
}

test("rolldown バンドル後の poem.cjs が --help / schema と CliServer 経由のコマンドを実行できる", async t => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "poem-cli-"));
  t.after(() => fs.rm(tmpDir, { recursive: true, force: true }));

  const bundlePath = path.join(tmpDir, "poem.cjs");
  execFileSync(path.join(root, "node_modules", ".bin", "rolldown"), [
    path.join(root, "desktop", "cli.mjs"),
    "--platform", "node",
    "--format", "cjs",
    "--file", bundlePath,
  ], { cwd: root, stdio: "pipe" });

  const run = (args, extraEnv) => runNode(bundlePath, args, extraEnv);

  // 1. オフラインで --help と schema が動作する
  const help = await run(["--help"]);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /poem settings set/);

  const schemaRes = await run(["schema"]);
  assert.equal(schemaRes.status, 0);
  const schema = JSON.parse(schemaRes.stdout);
  assert.equal(schema.version, 1);
  assert.ok(schema.settings.editor.colorTheme.builtinIds.includes("paper"));
  assert.ok(schema.keybindings.commands.some(c => c.id === "strike"));
  assert.ok(schema.keybindings.reservedKeys.includes("Mod-z"));

  // 2. 未起動時は分かりやすいエラーを返す
  const sockPath = path.join(tmpDir, "cli.sock");
  const notRunning = await run(["--socket", sockPath, "settings", "get"]);
  assert.equal(notRunning.status, 1);
  assert.match(notRunning.stderr, /起動中の Poem に接続できません/);

  // 3. CliServer を起動してソケット経由で往復通信する
  const received = [];
  const server = new CliServer(tmpDir, async req => {
    received.push(req);
    if (req.command === "app.openFiles") return { ok: true, result: { opened: req.args.paths } };
    if (req.command === "settings.get") return { ok: true, result: { editor: { fontSize: 15 } } };
    if (req.command === "settings.apply") return { ok: true, result: req.args.patch };
    if (req.command === "theme.add") return { ok: true, result: { name: req.args.name, apply: req.args.apply } };
    if (req.command === "keybindings.update") return { ok: true, result: req.args };
    if (req.command === "notation.update") return { ok: true, result: req.args };
    return { ok: false, error: "bad", problems: ["detail 1"] };
  }, { socketPath: sockPath });
  await server.start();
  t.after(() => server.close());

  const getRes = await run(["--socket", sockPath, "settings", "get"]);
  assert.equal(getRes.status, 0, getRes.stderr);
  assert.equal(JSON.parse(getRes.stdout).editor.fontSize, 15);

  const setRes = await run(["--socket", sockPath, "settings", "set", "editor.fontSize", "18"]);
  assert.equal(setRes.status, 0);
  assert.deepEqual(JSON.parse(setRes.stdout), { editor: { fontSize: 18 } });

  // ドット入り色キー (heading.foreground) の settings set
  const dotColorRes = await run(["--socket", sockPath, "settings", "set", "editor.colorCustomizations.paper.heading.foreground", "#333333"]);
  assert.equal(dotColorRes.status, 0, dotColorRes.stderr);
  assert.deepEqual(JSON.parse(dotColorRes.stdout), { editor: { colorCustomizations: { paper: { "heading.foreground": "#333333" } } } });

  // settings apply --json / --file / 存在しないファイルエラー / 引数欠落エラー
  const applyJsonRes = await run(["--socket", sockPath, "settings", "apply", "--json", '{"editor":{"wrapWidth":720}}']);
  assert.equal(applyJsonRes.status, 0);
  assert.deepEqual(JSON.parse(applyJsonRes.stdout), { editor: { wrapWidth: 720 } });

  const patchFile = path.join(tmpDir, "patch.json");
  await fs.writeFile(patchFile, JSON.stringify({ window: { transparency: 30 } }), "utf8");
  const applyFileRes = await run(["--socket", sockPath, "settings", "apply", "--file", patchFile]);
  assert.equal(applyFileRes.status, 0);
  assert.deepEqual(JSON.parse(applyFileRes.stdout), { window: { transparency: 30 } });

  const missingFileRes = await run(["--socket", sockPath, "settings", "apply", "--file", path.join(tmpDir, "missing.json")]);
  assert.equal(missingFileRes.status, 1);
  assert.match(missingFileRes.stderr, /ファイルを読み込めません/);

  const missingFlagVal = await run(["--socket", sockPath, "settings", "apply", "--file"]);
  assert.equal(missingFlagVal.status, 1);
  assert.match(missingFlagVal.stderr, /--file/);

  // theme add <file> --apply & notation import <file> --replace
  const themeFile = path.join(tmpDir, "custom.json");
  await fs.writeFile(themeFile, JSON.stringify({ format: "poem-theme", version: 1, type: "dark" }), "utf8");
  const themeAddRes = await run(["--socket", sockPath, "theme", "add", themeFile, "--apply"]);
  assert.equal(themeAddRes.status, 0, themeAddRes.stderr);
  assert.deepEqual(JSON.parse(themeAddRes.stdout), { name: "custom", apply: true });

  const rulesFile = path.join(tmpDir, "rules.tsv");
  await fs.writeFile(rulesFile, "こんにちわ\tこんにちは\n", "utf8");
  const importRes = await run(["--socket", sockPath, "notation", "import", rulesFile, "--replace"]);
  assert.equal(importRes.status, 0, importRes.stderr);
  assert.deepEqual(JSON.parse(importRes.stdout), { rules: [{ actual: "こんにちわ", replacement: "こんにちは" }], replace: true });

  // ファイルオープン（直接指定・open サブコマンド・非対応拡張子・不存在ファイル）
  const mdFile = path.join(tmpDir, "note.md");
  await fs.writeFile(mdFile, "# Hello\n", "utf8");
  const directOpen = await run(["--socket", sockPath, mdFile]);
  assert.equal(directOpen.status, 0, directOpen.stderr);
  assert.deepEqual(JSON.parse(directOpen.stdout), { opened: [mdFile] });

  const explicitOpen = await run(["--socket", sockPath, "open", mdFile]);
  assert.equal(explicitOpen.status, 0, explicitOpen.stderr);
  assert.deepEqual(JSON.parse(explicitOpen.stdout), { opened: [mdFile] });

  const badExt = await run(["--socket", sockPath, rulesFile]);
  assert.equal(badExt.status, 1);
  assert.match(badExt.stderr, /対応していないファイル形式/);

  const missingMd = await run(["--socket", sockPath, path.join(tmpDir, "missing.md")]);
  assert.equal(missingMd.status, 1);
  assert.match(missingMd.stderr, /ファイルが見つかりません/);

  // ディレクトリ（通常のディレクトリおよび .md 拡張子付きディレクトリ）を弾く
  const dirRes = await run(["--socket", sockPath, tmpDir]);
  assert.equal(dirRes.status, 1);
  assert.match(dirRes.stderr, /ディレクトリは開けません/);

  const mdDir = path.join(tmpDir, "folder.md");
  await fs.mkdir(mdDir);
  const mdDirRes = await run(["--socket", sockPath, mdDir]);
  assert.equal(mdDirRes.status, 1);
  assert.match(mdDirRes.stderr, /ディレクトリは開けません/);

  // シンボリックリンクの実体が非対応拡張子なら拒否する
  const badLink = path.join(tmpDir, "bad-link.md");
  await fs.symlink(rulesFile, badLink);
  const badLinkRes = await run(["--socket", sockPath, badLink]);
  assert.equal(badLinkRes.status, 1);
  assert.match(badLinkRes.stderr, /実体の拡張子が一致しません/);

  // 複数ファイル同時指定と poem open "" の空パス拒否
  const poemFile = path.join(tmpDir, "second.poem");
  await fs.writeFile(poemFile, "<!-- poem 1\nmode: prose\n-->\n# Second\n\n", "utf8");
  const multiOpen = await run(["--socket", sockPath, mdFile, poemFile]);
  assert.equal(multiOpen.status, 0, multiOpen.stderr);
  assert.deepEqual(JSON.parse(multiOpen.stdout), { opened: [mdFile, poemFile] });

  const emptyOpen = await run(["--socket", sockPath, "open", ""]);
  assert.equal(emptyOpen.status, 1);
  assert.match(emptyOpen.stderr, /空です/);

  // 未起動時の POEM_APP_BIN 自動起動フォールバック（--socket 指定時は起動しない）
  const fakeApp = path.join(tmpDir, "fake-poem.sh");
  const launchLog = path.join(tmpDir, "launched.txt");
  await fs.writeFile(fakeApp, `#!/bin/sh\nprintf '%s\\n' "$@" > "${launchLog}"\n`, "utf8");
  await fs.chmod(fakeApp, 0o755);

  const deadSock = path.join(tmpDir, "dead.sock");
  const noAutoWithSocket = await run(["--socket", deadSock, mdFile], { POEM_APP_BIN: fakeApp });
  assert.equal(noAutoWithSocket.status, 1);

  const autoLaunch = await run([mdFile], { POEM_USER_DATA: path.join(tmpDir, "unstarted"), POEM_APP_BIN: fakeApp });
  assert.equal(autoLaunch.status, 0, autoLaunch.stderr);
  assert.equal(JSON.parse(autoLaunch.stdout).launched, true);

  const kbRes = await run(["--socket", sockPath, "keybindings", "set", "strike", "Mod-Shift-x"]);
  assert.equal(kbRes.status, 0);
  assert.deepEqual(JSON.parse(kbRes.stdout), { overrides: { strike: ["Mod-Shift-x"] } });

  const notRes = await run(["--socket", sockPath, "notation", "add", "シュミレーション", "シミュレーション"]);
  assert.equal(notRes.status, 0);
  assert.deepEqual(JSON.parse(notRes.stdout), { rules: [{ actual: "シュミレーション", replacement: "シミュレーション" }] });

  const errRes = await run(["--socket", sockPath, "theme", "list"]);
  assert.equal(errRes.status, 1);
  assert.match(errRes.stderr, /detail 1/);
});
