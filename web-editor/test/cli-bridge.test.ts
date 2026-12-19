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
  assert.ok(schema.settings.wallpaper.supportedExtensions.includes("png"));
  assert.ok(schema.settings.wallpaper.supportedExtensions.includes("webp"));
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

test("createCliBridge は設定・テーマ・ショートカット・校正ルールの操作を検証して適用する", async () => {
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
  const addRes = await handle({
    command: "theme.add",
    args: { source: JSON.stringify({ format: "poem-theme", version: 1, name: "抹茶", type: "light" }), name: "抹茶", apply: true },
  });
  assert.equal(addRes.ok, true);
  assert.equal(settings.colorTheme, "user-1");

  // settings.apply (layout と seconds 単位の slideshow.interval を含む)
  const applyRes = await handle({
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
  const badKb = await handle({ command: "keybindings.update", args: { overrides: { strike: ["Cmd-z", "a"] } } });
  assert.equal(badKb.ok, false);
  const conflictKb = await handle({ command: "keybindings.update", args: { overrides: { strike: ["Mod-b"] } } });
  assert.equal(conflictKb.ok, false);
  assert.ok(conflictKb.problems?.some(p => p.includes("bold")));
  const okKb = await handle({ command: "keybindings.update", args: { overrides: { strike: ["Mod-Shift-x"] } } });
  assert.equal(okKb.ok, true);
  assert.deepEqual(overrides.strike, ["Mod-Shift-x"]);
  const clearKb = await handle({ command: "keybindings.update", args: { overrides: { strike: [] } } });
  assert.equal(clearKb.ok, true);
  assert.deepEqual(overrides.strike, []);
  const resetKb = await handle({ command: "keybindings.update", args: { overrides: { strike: null } } });
  assert.equal(resetKb.ok, true);
  assert.equal("strike" in overrides, false);

  // notation.update (自己包含は拒否)
  const badNot = await handle({ command: "notation.update", args: { rules: [{ actual: "サーバ", replacement: "サーバー" }] } });
  assert.equal(badNot.ok, false);
  const okNot = await handle({ command: "notation.update", args: { rules: [{ actual: "こんにちわ", replacement: "こんにちは" }] } });
  assert.equal(okNot.ok, true);
  assert.equal(rules.length, 1);

  // theme.remove (組み込みテーマは拒否、ユーザーテーマは削除可)
  const rmBuiltin = await handle({ command: "theme.remove", args: { id: "paper" } });
  assert.equal(rmBuiltin.ok, false);
  const rmRes = await handle({ command: "theme.remove", args: { id: "user-1" } });
  assert.equal(rmRes.ok, true);
  assert.equal(settings.colorTheme, "paper");
});

test("createCliBridge は wallpaper コマンド群（一覧・追加・選択・次前・並び替え・削除・表示・レイアウト・スライドショー）を実行する", async () => {
  let wpEnabled = true;
  let wpActive: string | null = null;
  let wpItems: { id: string; name: string }[] = [];
  const wpLayouts: Record<string, { fit: "cover" | "contain"; x: number; y: number }> = {};
  let wpSlideshow = { enabled: false, interval: 5, unit: "minutes" as const, order: "sequential" as const };
  let seq = 0;

  const listSnapshot = () => ({
    enabled: wpEnabled,
    active: wpActive,
    count: wpItems.length,
    items: wpItems.map((item, idx) => ({
      id: item.id,
      name: item.name,
      label: item.name || `壁紙 ${idx + 1}`,
      active: item.id === wpActive,
      layout: wpLayouts[item.id] ?? { fit: "cover" as const, x: 50, y: 50 },
    })),
    slideshow: { ...wpSlideshow },
  });

  const handle = createCliBridge({
    theme: {
      getState: () => ({ settings: {} as any, userThemes: [], themes: [] }),
      applyPatch() {},
      addThemeText() { throw new Error("unused"); },
      removeThemeById() { return false; },
    },
    background: {
      getState: () => ({ transparency: 20, fade: { easing: "ease", duration: 400 } }),
      applyPatch() {},
    },
    wallpaper: {
      getState: () => ({ enabled: wpEnabled, layouts: { ...wpLayouts }, slideshow: { ...wpSlideshow } }),
      applyPatch(patch) {
        if (typeof patch.enabled === "boolean") wpEnabled = patch.enabled;
        if (patch.slideshow) wpSlideshow = { ...wpSlideshow, ...patch.slideshow } as typeof wpSlideshow;
      },
      list: listSnapshot,
      async addBuffers(entries) {
        const added = entries.map(e => {
          const id = `wp-${++seq}`;
          wpItems.push({ id, name: e.name });
          wpActive = id;
          return { id, name: e.name, label: e.name };
        });
        wpEnabled = true;
        return { added, active: wpActive, enabled: wpEnabled, count: wpItems.length };
      },
      async selectById(id, { show = false } = {}) {
        if (!wpItems.some(i => i.id === id)) throw new Error(`壁紙が見つかりません: ${id}`);
        wpActive = id;
        if (show) wpEnabled = true;
        return listSnapshot();
      },
      async stepBy(delta) {
        if (wpItems.length < 2) throw new Error("切り替える壁紙が2枚以上ありません");
        const idx = wpItems.findIndex(i => i.id === wpActive);
        wpActive = wpItems[(idx + delta + wpItems.length) % wpItems.length]!.id;
        return listSnapshot();
      },
      async reorderAll(ids) {
        const byId = new Map(wpItems.map(i => [i.id, i]));
        wpItems = ids.map(id => byId.get(id)!);
        return listSnapshot();
      },
      async removeById(id, { all = false } = {}) {
        if (all) {
          const removed = wpItems.map(i => i.id);
          wpItems = [];
          wpActive = null;
          return { removed, active: null, count: 0 };
        }
        wpItems = wpItems.filter(i => i.id !== id);
        wpActive = wpItems[0]?.id ?? null;
        return { removed: [id!], active: wpActive, count: wpItems.length };
      },
      updateLayoutFor(id, patch) {
        const target = id || wpActive;
        if (!target) throw new Error("対象の壁紙がありません");
        wpLayouts[target] = { ...(wpLayouts[target] ?? { fit: "cover", x: 50, y: 50 }), ...patch };
        return { id: target, layout: { ...wpLayouts[target]! } };
      },
    },
    bindings: { getOverrides: () => ({}), replaceOverrides() {} },
    notation: { get rules() { return []; }, set() { return true; } },
    builtinThemes: {},
  }, true);

  // 追加と一覧
  const addRes = await handle({
    command: "wallpaper.add",
    args: {
      files: [
        { bytes: new Uint8Array([1, 2]), type: "image/png", name: "朝", fileName: "morning.png" },
        { bytes: new Uint8Array([3, 4]), type: "image/jpeg", name: "night.jpg", fileName: "night.jpg" },
      ],
    },
  });
  assert.equal(addRes.ok, true);
  assert.equal((addRes.result as any).count, 2);

  const listRes = await handle({ command: "wallpaper.list" });
  assert.equal(listRes.ok, true);
  assert.equal((listRes.result as any).active, "wp-2");

  // 表示 OFF / ON・選択・次/前・並び替え
  const hideRes = await handle({ command: "wallpaper.hide" });
  assert.equal(hideRes.ok, true);
  assert.equal(wpEnabled, false);

  const selRes = await handle({ command: "wallpaper.select", args: { id: "wp-1", show: true } });
  assert.equal(selRes.ok, true);
  assert.equal(wpActive, "wp-1");
  assert.equal(wpEnabled, true);

  const nextRes = await handle({ command: "wallpaper.next" });
  assert.equal(nextRes.ok, true);
  assert.equal(wpActive, "wp-2");

  const reorderRes = await handle({ command: "wallpaper.reorder", args: { ids: ["wp-2", "wp-1"] } });
  assert.equal(reorderRes.ok, true);
  assert.deepEqual(wpItems.map(i => i.id), ["wp-2", "wp-1"]);

  // レイアウト検証と更新
  const badLayout = await handle({ command: "wallpaper.layout", args: { patch: { fit: "stretch", x: 200 } } });
  assert.equal(badLayout.ok, false);
  assert.equal(badLayout.problems?.length, 2);

  const okLayout = await handle({ command: "wallpaper.layout", args: { patch: { fit: "contain", x: 30, y: 70 } } });
  assert.equal(okLayout.ok, true);
  assert.deepEqual(okLayout.result, { id: "wp-2", layout: { fit: "contain", x: 30, y: 70 } });

  // スライドショー検証と更新
  const badSlide = await handle({ command: "wallpaper.slideshow", args: { patch: { unit: "seconds", interval: 1 } } });
  assert.equal(badSlide.ok, false);
  const okSlide = await handle({ command: "wallpaper.slideshow", args: { patch: { enabled: true, unit: "seconds", interval: 30, order: "random" } } });
  assert.equal(okSlide.ok, true);
  assert.deepEqual(okSlide.result, { enabled: true, unit: "seconds", interval: 30, order: "random" });

  // 削除
  const rmRes = await handle({ command: "wallpaper.remove", args: { id: "wp-1" } });
  assert.equal(rmRes.ok, true);
  assert.equal((rmRes.result as any).count, 1);

  const rmAllRes = await handle({ command: "wallpaper.remove", args: { all: true } });
  assert.equal(rmAllRes.ok, true);
  assert.equal((rmAllRes.result as any).count, 0);

  // 不正 bytes 拒否・wallpaper.show / prev / 引数なし slideshow
  const badBytes = await handle({ command: "wallpaper.add", args: { files: [{ bytes: "not-bytes", name: "a.png" }] } });
  assert.equal(badBytes.ok, false);
  const showRes = await handle({ command: "wallpaper.show" });
  assert.equal(showRes.ok, true);
  assert.equal(wpEnabled, true);
  const slideGet = await handle({ command: "wallpaper.slideshow", args: { patch: {} } });
  assert.equal(slideGet.ok, true);
  assert.deepEqual(slideGet.result, { enabled: true, interval: 30, unit: "seconds", order: "random" });
  const prevEmpty = await handle({ command: "wallpaper.prev" });
  assert.equal(prevEmpty.ok, false);
});
