const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { SettingsStore, themeIdFromFile, themeFileFromId } = require("./settings-store.cjs");

test("themeIdFromFile / themeFileFromId の変換と不正ID拒否", () => {
  assert.equal(themeIdFromFile("matcha.json"), "user:matcha");
  assert.equal(themeIdFromFile("user-abc123.json"), "user-abc123");
  assert.equal(themeFileFromId("user:matcha"), "matcha.json");
  assert.equal(themeFileFromId("user:matcha.JSON"), "matcha.JSON");
  assert.equal(themeFileFromId("user-abc123"), "user-abc123.json");
  assert.throws(() => themeFileFromId("../evil"));
  assert.throws(() => themeFileFromId(".hidden"));
  assert.throws(() => themeFileFromId("a/b"));
  assert.throws(() => themeFileFromId("user:a:b"));
  assert.throws(() => themeFileFromId("user:a*b"));
  assert.throws(() => themeFileFromId(""));
});

test("設定ファイルとテーマの保存・読み込み・削除とステータス出力", async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "poem-settings-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));

  const store = new SettingsStore(dir, {
    appVersion: "0.2.0",
    skillPath: "/Applications/Poem.app/Contents/Resources/skills/poem/SKILL.md",
  });
  t.after(() => store.close());

  const initial = await store.load();
  assert.deepEqual(initial, {
    settings: { exists: false, text: null },
    keybindings: { exists: false, text: null },
    notationRules: { exists: false, text: null },
    themes: [],
  });

  await store.saveFile("settings", JSON.stringify({ version: 1, editor: { colorTheme: "sepia" } }, null, 2));
  await store.saveFile("keybindings", JSON.stringify({ strike: ["Mod-Shift-x"] }, null, 2));
  await store.saveFile("notationRules", JSON.stringify({ version: 1, rules: [{ actual: "サーバ", replacement: "サーバー" }] }, null, 2));
  const savedTheme = await store.saveTheme("user:matcha", JSON.stringify({ format: "poem-theme", version: 1, type: "light", name: "抹茶" }));
  assert.deepEqual(savedTheme, { file: "matcha.json", id: "user:matcha" });

  const reloaded = await new SettingsStore(dir).load();
  assert.equal(reloaded.settings.exists, true);
  assert.equal(JSON.parse(reloaded.settings.text).editor.colorTheme, "sepia");
  assert.equal(reloaded.keybindings.exists, true);
  assert.deepEqual(JSON.parse(reloaded.keybindings.text).strike, ["Mod-Shift-x"]);
  assert.equal(reloaded.notationRules.exists, true);
  assert.equal(JSON.parse(reloaded.notationRules.text).rules[0].replacement, "サーバー");
  assert.equal(reloaded.themes.length, 1);
  assert.equal(reloaded.themes[0].id, "user:matcha");
  assert.equal(reloaded.themes[0].file, "matcha.json");

  await store.deleteTheme("user:matcha");
  assert.equal((await store.load()).themes.length, 0);

  await store.writeStatus({
    ok: false,
    files: {
      "settings.json": { ok: true, problems: [] },
      themes: { "broken.json": { ok: false, id: "user:broken", problems: ["type: light または dark で指定してください"] } },
    },
  });
  const status = JSON.parse(await fs.readFile(path.join(dir, "settings-status.json"), "utf8"));
  assert.equal(status.version, 1);
  assert.equal(status.appVersion, "0.2.0");
  assert.equal(status.skillPath, "/Applications/Poem.app/Contents/Resources/skills/poem/SKILL.md");
  assert.equal(status.ok, false);
  assert.equal(status.files.themes["broken.json"].ok, false);
});

test("外部編集を watch で検知し、自己書き込みと settings-status.json は無視する", async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "poem-settings-watch-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));

  const store = new SettingsStore(dir, { debounceMs: 40 });
  t.after(() => store.close());
  await store.load();

  const events = [];
  let resolveNext;
  const waitNext = () => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out waiting for settings change")), 2000);
    resolveNext = data => { clearTimeout(timer); resolve(data); };
  });

  store.watch(data => {
    events.push(data);
    if (resolveNext) {
      const fn = resolveNext;
      resolveNext = null;
      fn(data);
    }
  });

  // 自己書き込みとステータス更新では通知されない。
  await store.saveFile("settings", JSON.stringify({ version: 1, editor: { colorTheme: "paper" } }));
  await store.writeStatus({ ok: true, files: {} });
  await new Promise(resolve => setTimeout(resolve, 120));
  assert.equal(events.length, 0);

  // 外部からの settings.json 変更を検知する。
  const nextSettings = waitNext();
  await fs.writeFile(path.join(dir, "settings.json"), JSON.stringify({ version: 1, editor: { colorTheme: "midnight" } }), "utf8");
  const changed1 = await nextSettings;
  assert.equal(JSON.parse(changed1.settings.text).editor.colorTheme, "midnight");

  // 後から themes/ を作ってテーマJSONを追加しても検知する。
  const nextTheme = waitNext();
  await fs.mkdir(path.join(dir, "themes"), { recursive: true });
  await fs.writeFile(path.join(dir, "themes", "forest.json"), JSON.stringify({ format: "poem-theme", version: 1, type: "dark" }), "utf8");
  const changed2 = await nextTheme;
  assert.equal(changed2.themes.length, 1);
  assert.equal(changed2.themes[0].id, "user:forest");
});
