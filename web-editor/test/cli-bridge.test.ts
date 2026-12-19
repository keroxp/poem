import { test } from "node:test";
import assert from "node:assert/strict";
import { createCliBridge } from "../src/cli-bridge.ts";
import { buildCliSchema, validateSettingsPatch } from "../src/cli-schema.ts";
import { commands, reservedKeys } from "../src/keybindings.ts";
import { builtinThemeIds, parseTheme } from "../src/theme.ts";

test("buildCliSchema は全組み込みテーマ・全コマンド ID・全予約キーを網羅する", () => {
  const schema = buildCliSchema();
  for (const id of builtinThemeIds) {
    assert.ok(schema.settings.editor.colorTheme.builtinIds.includes(id));
  }
  const cmdIds = new Set(schema.keybindings.commands.map(c => c.id));
  for (const cmd of commands) assert.ok(cmdIds.has(cmd.id));
  for (const key of reservedKeys) assert.ok(schema.keybindings.reservedKeys.includes(key));
});

test("validateSettingsPatch は正常値を通し、不正なキー・型・範囲・小数を拒否する", () => {
  assert.deepEqual(validateSettingsPatch({
    editor: { colorTheme: "paper", fontSize: 16, shapeCustomizations: { paper: { controlRadius: 8 } } },
    window: { transparency: 25, fade: { easing: "ease-in-out", duration: 500 } },
    wallpaper: { enabled: false, slideshow: { enabled: true, unit: "seconds", interval: 10, order: "random" } },
    layout: {
      panels: { left: { open: true, width: 260 }, right: { open: true, width: null }, bottom: { open: false, height: 180 }, formatBar: false },
      tools: { library: "left", outline: "left", notation: "right", splits: { left: 0.4 }, collapsed: { outline: true } },
    },
  }, ["paper"]), []);

  const problems = validateSettingsPatch({
    unknown: 1,
    editor: { colorTheme: "missing", fontSize: 99, shapeCustomizations: { paper: { controlRadius: 6.5 } } },
    window: { transparency: 200 },
    wallpaper: { slideshow: { unit: "seconds", interval: 1 } },
    layout: {
      panels: { left: { width: 50 }, bottom: { height: 999 }, formatBar: "yes" },
      tools: { outline: "top", splits: { left: 0.99 }, collapsed: { unknownTool: true } },
    },
  }, ["paper"]);
  assert.ok(problems.some(p => p.includes("unknown")));
  assert.ok(problems.some(p => p.includes("colorTheme")));
  assert.ok(problems.some(p => p.includes("fontSize")));
  assert.ok(problems.some(p => p.includes("controlRadius")));
  assert.ok(problems.some(p => p.includes("transparency")));
  assert.ok(problems.some(p => p.includes("interval")));
  assert.ok(problems.some(p => p.includes("layout.panels.left.width")));
  assert.ok(problems.some(p => p.includes("layout.panels.bottom.height")));
  assert.ok(problems.some(p => p.includes("layout.tools.outline")));
  assert.ok(problems.some(p => p.includes("layout.tools.splits.left")));

  // currentSlideshowUnit = "seconds" 時の interval 範囲検証
  assert.deepEqual(validateSettingsPatch({ wallpaper: { slideshow: { interval: 1800 } } }, ["paper"], "seconds"), []);
  const secProblems = validateSettingsPatch({ wallpaper: { slideshow: { interval: 2 } } }, ["paper"], "seconds");
  assert.ok(secProblems.some(p => p.includes("interval")));

  // プロトタイプ継承キー拒否
  const protoProblems = validateSettingsPatch({
    editor: {
      colorCustomizations: { paper: { toString: "#112233" } },
      shapeCustomizations: { paper: { toString: null } },
    },
    wallpaper: { layouts: JSON.parse('{"__proto__":{"fit":"cover"},"constructor":{"fit":"cover"}}') },
  }, ["paper"]);
  assert.ok(protoProblems.some(p => p.includes("colorCustomizations.paper.toString")));
  assert.ok(protoProblems.some(p => p.includes("shapeCustomizations.paper.toString")));
  assert.ok(protoProblems.some(p => p.includes("wallpaper.layouts.__proto__")));
  assert.ok(protoProblems.some(p => p.includes("wallpaper.layouts.constructor")));
});

test("createCliBridge は設定・テーマ・ショートカット・校正ルールの操作を検証して適用する", () => {
  const settings: Record<string, any> = {
    colorTheme: "paper",
    colorCustomizations: {},
    shapeCustomizations: {},
    fontSize: 15,
  };
  let userThemes: { id: string; name: string; source: string }[] = [];
  let bg = { transparency: 20, fade: { easing: "ease" as const, duration: 400 } };
  let wp = { enabled: true, layouts: {}, slideshow: { enabled: false, interval: 5, unit: "seconds" as const, order: "sequential" as const } };
  let overrides: Record<string, string[]> = {};
  let rules: { actual: string; replacement: string }[] = [];
  let layoutState = {
    panels: { left: { open: true, width: null as number | null }, right: { open: false, width: null as number | null }, bottom: { open: false, height: null as number | null }, formatBar: true },
    tools: { library: "left" as const, outline: "right" as const, notation: "bottom" as const, splits: { left: 0.5, right: 0.5, bottom: 0.5 }, collapsed: { library: false, outline: false, notation: false } },
  };

  const handle = createCliBridge({
    theme: {
      getState: () => ({
        settings: settings as any,
        userThemes,
        themes: [
          { id: "paper", name: "ペーパー", type: "light", builtin: true, colors: {}, shape: {}, fonts: {}, decorations: {} },
          ...userThemes.map(u => ({ id: u.id, name: u.name, type: parseTheme(u.source).type, builtin: false, colors: {}, shape: {}, fonts: {}, decorations: {} })),
        ],
      }),
      applyPatch(patch) { Object.assign(settings, patch); },
      addThemeText(source, name, applyNow) {
        parseTheme(source);
        const item = { id: `user-${userThemes.length + 1}`, name, source };
        userThemes = [...userThemes, item];
        if (applyNow) settings.colorTheme = item.id;
        return item;
      },
      removeThemeById(id) {
        const before = userThemes.length;
        userThemes = userThemes.filter(u => u.id !== id);
        if (settings.colorTheme === id) settings.colorTheme = "paper";
        return userThemes.length < before;
      },
    },
    background: {
      getState: () => bg,
      applyPatch(patch) { bg = { ...bg, ...patch, fade: { ...bg.fade, ...patch.fade } } as typeof bg; },
    },
    wallpaper: {
      getState: () => wp,
      applyPatch(patch) { wp = { ...wp, ...patch } as typeof wp; },
    },
    bindings: {
      getOverrides: () => overrides,
      replaceOverrides(next) { overrides = next; },
    },
    notation: {
      get rules() { return rules; },
      set(next) { rules = next; return true; },
    },
    layout: {
      getState: () => layoutState,
      applyPatch(patch: any) {
        if (patch.panels) layoutState = { ...layoutState, panels: { ...layoutState.panels, ...patch.panels } };
        if (patch.tools) layoutState = { ...layoutState, tools: { ...layoutState.tools, ...patch.tools } };
      },
    },
    builtinThemes: { paper: { format: "poem-theme", version: 1, name: "ペーパー", type: "light" } },
  }, true);

  // theme.add + apply
  const addRes = handle({
    command: "theme.add",
    args: { source: JSON.stringify({ format: "poem-theme", version: 1, name: "抹茶", type: "light" }), name: "抹茶", apply: true },
  });
  assert.equal(addRes.ok, true);
  assert.equal(settings.colorTheme, "user-1");

  // settings.apply (layout と seconds 単位の slideshow.interval を含む)
  const applyRes = handle({
    command: "settings.apply",
    args: {
      patch: {
        editor: { fontSize: 18 },
        window: { transparency: 30 },
        wallpaper: { slideshow: { interval: 1800 } },
        layout: { panels: { formatBar: false }, tools: { outline: "left" } },
      },
    },
  });
  assert.equal(applyRes.ok, true);
  assert.equal(settings.fontSize, 18);
  assert.equal(bg.transparency, 30);
  assert.equal(layoutState.panels.formatBar, false);
  assert.equal(layoutState.tools.outline, "left");

  // keybindings.update (予約キー・割り当て不可キー・他コマンドとの競合は拒否、clear/reset を検証)
  const badKb = handle({ command: "keybindings.update", args: { overrides: { strike: ["Cmd-z", "a"] } } });
  assert.equal(badKb.ok, false);
  const conflictKb = handle({ command: "keybindings.update", args: { overrides: { strike: ["Mod-b"] } } });
  assert.equal(conflictKb.ok, false);
  assert.ok(conflictKb.problems?.some(p => p.includes("bold")));
  const okKb = handle({ command: "keybindings.update", args: { overrides: { strike: ["Mod-Shift-x"] } } });
  assert.equal(okKb.ok, true);
  assert.deepEqual(overrides.strike, ["Mod-Shift-x"]);
  const clearKb = handle({ command: "keybindings.update", args: { overrides: { strike: [] } } });
  assert.equal(clearKb.ok, true);
  assert.deepEqual(overrides.strike, []);
  const resetKb = handle({ command: "keybindings.update", args: { overrides: { strike: null } } });
  assert.equal(resetKb.ok, true);
  assert.equal("strike" in overrides, false);

  // notation.update (自己包含は拒否)
  const badNot = handle({ command: "notation.update", args: { rules: [{ actual: "サーバ", replacement: "サーバー" }] } });
  assert.equal(badNot.ok, false);
  const okNot = handle({ command: "notation.update", args: { rules: [{ actual: "こんにちわ", replacement: "こんにちは" }] } });
  assert.equal(okNot.ok, true);
  assert.equal(rules.length, 1);

  // theme.remove (組み込みテーマは拒否、ユーザーテーマは削除可)
  const rmBuiltin = handle({ command: "theme.remove", args: { id: "paper" } });
  assert.equal(rmBuiltin.ok, false);
  const rmRes = handle({ command: "theme.remove", args: { id: "user-1" } });
  assert.equal(rmRes.ok, true);
  assert.equal(settings.colorTheme, "paper");
});
