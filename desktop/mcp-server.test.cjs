const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync, spawn } = require("node:child_process");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const readline = require("node:readline");

const root = path.resolve(__dirname, "..");

function createRpcClient(child) {
  const rl = readline.createInterface({ input: child.stdout });
  const pending = new Map();
  let seq = 1;
  rl.on("line", line => {
    const msg = JSON.parse(line);
    const entry = pending.get(msg.id);
    if (entry) {
      pending.delete(msg.id);
      entry.resolve(msg);
    }
  });
  return {
    request(method, params) {
      const id = seq++;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`RPC timeout: ${method}`));
        }, 5000);
        pending.set(id, {
          resolve: msg => { clearTimeout(timer); resolve(msg); },
        });
        child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
      });
    },
    close() {
      rl.close();
      child.kill();
    },
  };
}

test("rolldown バンドル後の MCP サーバーで全ツールとリソースが stdio 経由で動作する", async t => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "poem-mcp-"));
  t.after(() => fs.rm(tmpDir, { recursive: true, force: true }));

  const bundlePath = path.join(tmpDir, "server.cjs");
  execFileSync(path.join(root, "node_modules", ".bin", "rolldown"), [
    path.join(root, "desktop", "mcp-server.mjs"),
    "--platform", "node",
    "--format", "cjs",
    "--file", bundlePath,
  ], { cwd: root, stdio: "pipe" });

  const userData = path.join(tmpDir, "userData");
  const child = spawn(process.execPath, [
    bundlePath,
    "--user-data", userData,
    "--docs-dir", path.join(root, "skills", "poem", "references"),
  ], { stdio: ["pipe", "pipe", "pipe"] });
  const rpc = createRpcClient(child);
  t.after(() => rpc.close());

  // 1. initialize & tools/list
  const init = await rpc.request("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test", version: "1.0" } });
  assert.equal(init.result.serverInfo.name, "poem-settings");
  const toolsRes = await rpc.request("tools/list");
  assert.ok(toolsRes.result.tools.some(tool => tool.name === "upsert_theme"));
  assert.ok(toolsRes.result.tools.some(tool => tool.name === "update_settings"));

  // 2. upsert_theme (不正な色は拒否して書き込まない)
  const badTheme = await rpc.request("tools/call", {
    name: "upsert_theme",
    arguments: { slug: "bad", theme: { format: "poem-theme", version: 1, type: "light", colors: { accent: "nope" } } },
  });
  assert.equal(badTheme.result.isError, true);

  // 3. upsert_theme (正常作成 + apply: true)
  const goodTheme = await rpc.request("tools/call", {
    name: "upsert_theme",
    arguments: {
      slug: "matcha",
      theme: { format: "poem-theme", version: 1, name: "抹茶", type: "light", colors: { background: "#f2f5ef", accent: "#4d7c4a" } },
      apply: true,
    },
  });
  assert.notEqual(goodTheme.result.isError, true);
  const themePayload = JSON.parse(goodTheme.result.content[0].text);
  assert.equal(themePayload.id, "user:matcha");
  assert.equal(themePayload.applied, true);

  // 4. update_settings (部分更新で fontSize だけ変えても colorTheme は維持される)
  const updated = await rpc.request("tools/call", {
    name: "update_settings",
    arguments: { editor: { fontSize: 17 }, window: { transparency: 35 } },
  });
  assert.notEqual(updated.result.isError, true);
  const settingsData = JSON.parse(updated.result.content[0].text);
  assert.equal(settingsData.settings.editor.colorTheme, "user:matcha");
  assert.equal(settingsData.settings.editor.fontSize, 17);
  assert.equal(settingsData.settings.window.transparency, 35);

  // 5. update_keybindings (予約キー・割り当て不可キーは拒否、正常キーは保存)
  const badKey = await rpc.request("tools/call", {
    name: "update_keybindings",
    arguments: { overrides: { strike: ["Mod-z"] } },
  });
  assert.equal(badKey.result.isError, true);
  const unassignableKey = await rpc.request("tools/call", {
    name: "update_keybindings",
    arguments: { overrides: { strike: ["a", "Escape"] } },
  });
  assert.equal(unassignableKey.result.isError, true);
  if (process.platform === "darwin") {
    const cmdZ = await rpc.request("tools/call", {
      name: "update_keybindings",
      arguments: { overrides: { strike: ["Cmd-z"] } },
    });
    assert.equal(cmdZ.result.isError, true);
  }
  const okKey = await rpc.request("tools/call", {
    name: "update_keybindings",
    arguments: { overrides: { strike: ["Mod-Shift-x"] } },
  });
  assert.notEqual(okKey.result.isError, true);

  // 6. update_notation_rules (自己包含は拒否、正常ルールは保存)
  const badRule = await rpc.request("tools/call", {
    name: "update_notation_rules",
    arguments: { rules: [{ actual: "サーバ", replacement: "サーバー" }] },
  });
  assert.equal(badRule.result.isError, true);
  const okRule = await rpc.request("tools/call", {
    name: "update_notation_rules",
    arguments: { rules: [{ actual: "シュミレーション", replacement: "シミュレーション" }] },
  });
  assert.notEqual(okRule.result.isError, true);
  assert.equal(JSON.parse(okRule.result.content[0].text).count, 1);

  // 7. delete_theme (使用中テーマを削除すると settings.json 実ファイルの colorTheme がフォールバックへ更新される)
  await rpc.request("tools/call", {
    name: "update_settings",
    arguments: { editor: { colorCustomizations: { "user:matcha": { accent: "#112233" } } } },
  });
  const delRes = await rpc.request("tools/call", { name: "delete_theme", arguments: { id: "user:matcha" } });
  assert.notEqual(delRes.result.isError, true);
  const rawSettingsOnDisk = JSON.parse(await fs.readFile(path.join(userData, "settings.json"), "utf8"));
  assert.equal(rawSettingsOnDisk.editor.colorTheme, "paper");
  assert.equal(rawSettingsOnDisk.editor.colorCustomizations["user:matcha"], undefined);

  // dark テーマの削除時は midnight にフォールバックする
  await rpc.request("tools/call", {
    name: "upsert_theme",
    arguments: { slug: "night", theme: { format: "poem-theme", version: 1, name: "夜", type: "dark" }, apply: true },
  });
  await rpc.request("tools/call", { name: "delete_theme", arguments: { id: "user:night" } });
  const rawAfterDarkDel = JSON.parse(await fs.readFile(path.join(userData, "settings.json"), "utf8"));
  assert.equal(rawAfterDarkDel.editor.colorTheme, "midnight");

  // 8. get_theme で壊れたテーマ JSON を読んでもクラッシュせず parseError と rawText を返す
  await fs.mkdir(path.join(userData, "themes"), { recursive: true });
  await fs.writeFile(path.join(userData, "themes", "broken.json"), "{ invalid json", "utf8");
  const brokenRead = await rpc.request("tools/call", { name: "get_theme", arguments: { id: "user:broken" } });
  assert.notEqual(brokenRead.result.isError, true);
  const brokenPayload = JSON.parse(brokenRead.result.content[0].text);
  assert.ok(brokenPayload.parseError);
  assert.equal(brokenPayload.rawText, "{ invalid json");

  // 9. resources/list & resources/read
  const resList = await rpc.request("resources/list");
  assert.ok(resList.result.resources.some(r => r.uri === "poem://docs/settings"));
  const docRead = await rpc.request("resources/read", { uri: "poem://docs/settings" });
  assert.ok(docRead.result.contents[0].text.includes("settings.json"));
});
