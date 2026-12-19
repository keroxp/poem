import { test } from "node:test";
import assert from "node:assert/strict";
import { createSettingsSync, type SettingsSyncTargets } from "../src/settings-sync.ts";
import type { PoemDesktop, SettingsSnapshot, SettingsStatusPayload } from "../src/types.ts";

function flushMicrotasks() {
  return new Promise(resolve => setTimeout(resolve, 20));
}

function createFakeTargets() {
  let themeState = {
    settings: { colorTheme: "paper", colorCustomizations: {}, shapeCustomizations: {}, fontSize: 15 },
    userThemes: [] as { id: string; name: string; source: string }[],
  };
  let bgState = { transparency: 20, fade: { easing: "ease" as const, duration: 400 } };
  let wpState = { enabled: true, layouts: {}, slideshow: { enabled: false, interval: 5, unit: "minutes" as const, order: "sequential" as const } };
  let overrides: Record<string, string[]> = {};
  let rules: { actual: string; replacement: string }[] = [];
  const bindingListeners = new Set<() => void>();
  const notationListeners = new Set<() => void>();
  const appliedThemeCalls: { settings: unknown; userThemes: unknown }[] = [];

  const targets = {
    theme: {
      getState: () => themeState,
      applyExternal(nextSettings: any, nextUserThemes: any) {
        appliedThemeCalls.push({ settings: nextSettings, userThemes: nextUserThemes });
        if (nextUserThemes !== null) themeState = { ...themeState, userThemes: nextUserThemes };
        if (nextSettings !== null) themeState = { ...themeState, settings: nextSettings };
      },
    },
    background: {
      getState: () => bgState,
      applyExternal(next: any) { bgState = next; },
    },
    wallpaper: {
      getState: () => wpState,
      applyExternal(next: any) { wpState = next; },
    },
    bindings: {
      getOverrides: () => overrides,
      replaceExternal(next: any) { overrides = next; },
      onUserChange(fn: () => void) { bindingListeners.add(fn); return () => bindingListeners.delete(fn); },
    },
    notation: {
      get rules() { return rules; },
      replaceExternal(next: any) { rules = next; },
      onUserChange(fn: () => void) { notationListeners.add(fn); return () => notationListeners.delete(fn); },
    },
  };

  return {
    targets: targets as unknown as SettingsSyncTargets,
    get themeState() { return themeState; },
    get bgState() { return bgState; },
    get overrides() { return overrides; },
    get rules() { return rules; },
    appliedThemeCalls,
  };
}

test("初回起動時に未作成の JSON ファイルを移行し、既存の themes/ も UI へ反映する", async () => {
  const savedFiles: Record<string, string> = {};
  const statuses: SettingsStatusPayload[] = [];
  const changeListeners: ((snapshot: SettingsSnapshot) => void)[] = [];

  const existingThemeSource = JSON.stringify({ format: "poem-theme", version: 1, name: "抹茶", type: "light" });
  const initialSnapshot: SettingsSnapshot = {
    settings: { exists: false, text: null },
    keybindings: { exists: false, text: null },
    notationRules: { exists: false, text: null },
    themes: [{ file: "matcha.json", id: "user:matcha", size: existingThemeSource.length, text: existingThemeSource }],
  };

  const desktop: PoemDesktop = {
    platform: "darwin",
    setAppearance() {},
    showNoteMenu() {},
    onEditCommand() {},
    onFlushNotes() {},
    async settings(command: string, ...args: unknown[]): Promise<any> {
      if (command === "load") return initialSnapshot;
      if (command === "saveFile") { savedFiles[args[0] as string] = args[1] as string; return true; }
      if (command === "writeStatus") { statuses.push(args[0] as SettingsStatusPayload); return true; }
      return true;
    },
    onSettingsChanged(listener) { changeListeners.push(listener); },
  };

  const fake = createFakeTargets();
  const sync = createSettingsSync(desktop);
  sync.attach(fake.targets);
  await flushMicrotasks();

  // 3ファイルが自動マイグレーションで書き出される
  assert.ok(savedFiles.settings);
  assert.ok(savedFiles.keybindings);
  assert.ok(savedFiles.notationRules);
  // 既存 themes/matcha.json が初回起動時に UI へ反映されている
  assert.equal(fake.themeState.userThemes.length, 1);
  assert.equal(fake.themeState.userThemes[0]!.id, "user:matcha");
  assert.equal(statuses.at(-1)?.ok, true);

  // 外部変更イベントで settings / keybindings / notationRules がライブ反映される
  assert.equal(changeListeners.length, 1);
  changeListeners[0]!({
    settings: {
      exists: true,
      text: JSON.stringify({ version: 1, editor: { colorTheme: "user:matcha", fontSize: 18 }, window: { transparency: 40 } }),
    },
    keybindings: { exists: true, text: JSON.stringify({ strike: ["Mod-Shift-x"] }) },
    notationRules: { exists: true, text: JSON.stringify({ version: 1, rules: [{ actual: "こんにちわ", replacement: "こんにちは" }] }) },
    themes: initialSnapshot.themes,
  });
  await flushMicrotasks();

  assert.equal(fake.themeState.settings.colorTheme, "user:matcha");
  assert.equal(fake.themeState.settings.fontSize, 18);
  assert.equal(fake.bgState.transparency, 40);
  assert.deepEqual(fake.overrides.strike, ["Mod-Shift-x"]);
  assert.equal(fake.rules.length, 1);
  assert.equal(statuses.at(-1)?.ok, true);
});
