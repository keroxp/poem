import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  activeThemeId, addUserTheme, baseColorKeys, builtinThemeIds, colorVariables, decorationTargets, decorationCss, defaultColors, defaultSettings, migrateLegacySettings,
  parseTheme, readSettings, readUserThemes, removeUserTheme, resolveColors, restoreUserTheme, selectTheme, ThemeError,
  themeCss, themeList, validateTheme,
} from "../src/theme.js";

const json = path => readFileSync(new URL(path, import.meta.url), "utf8");
const builtins = Object.fromEntries(builtinThemeIds.map(id => [id, JSON.parse(json(`../src/themes/${id}.json`))]));
const theme = extra => JSON.stringify({ format: "poem-theme", version: 1, type: "light", ...extra });
const problems = source => {
  try { parseTheme(source); } catch (error) { assert.ok(error instanceof ThemeError); return error.problems; }
  assert.fail("エラーになるはずです");
};

test("組み込みテーマは同じ JSON 形式で、全項目を書き、既定の配色と一致する", () => {
  for (const id of builtinThemeIds) {
    const parsed = validateTheme(builtins[id]);
    assert.deepEqual(Object.keys(parsed.colors), Object.keys(colorVariables), id);
    assert.deepEqual(Object.keys(builtins[id].decorations), Object.keys(decorationTargets), id);
  }
  const pick = colors => Object.fromEntries(baseColorKeys.map(key => [key, colors[key]]));
  assert.deepEqual(pick(builtins.paper.colors), defaultColors.light);
  assert.deepEqual(pick(builtins.midnight.colors), defaultColors.dark);
  // 全項目を書いても、要素の色は省略したときと同じく基本色を参照する。
  const { decorations, ...rest } = validateTheme(builtins.paper);
  assert.deepEqual(resolveColors(rest), resolveColors({ type: "light", colors: {} }));
  assert.ok(decorations.bold);
});

test("要素の色には基本色の名前を書ける", () => {
  const parsed = parseTheme(theme({ colors: { "heading.foreground": "accent", "quote.background": "surface" } }));
  const colors = resolveColors(parsed, { accent: "#ff0000" });
  assert.equal(colors["--editor-heading-text"], "var(--accent)");
  assert.equal(colors["--accent"], "#ff0000");
  assert.equal(colors["--editor-quote-background"], "var(--surface)");
  const list = problems(theme({ colors: { foreground: "muted", "quote.border": "quote.foreground" } }));
  assert.ok(list.some(line => line.startsWith("colors.foreground")));
  assert.ok(list.some(line => line.startsWith("colors.quote.border")));
});

test("書かれていない色は type の既定値と基本色から補う", () => {
  const dark = parseTheme(theme({ type: "dark", colors: { foreground: "#ffffff" } }));
  const colors = resolveColors(dark);
  assert.equal(colors["--text"], "#ffffff");
  assert.equal(colors["--paper"], defaultColors.dark.background);
  assert.equal(colors["--editor-heading-text"], "var(--text)");
  assert.equal(colors["--editor-quote-background"], "transparent");
  assert.equal(resolveColors(dark, { "quote.background": "#123456", bogus: "#000000" })["--editor-quote-background"], "#123456");
});

test("テーマを1枚の CSS にする", () => {
  const css = themeCss(parseTheme(theme({ colors: { accent: "#112233" }, decorations: { bold: { color: "#ff0000" } } })));
  assert.match(css, /^:root:root \{\n  color-scheme: light;\n/);
  assert.match(css, /--accent: #112233;/);
  assert.match(css, /\.note-strong[^{]*\{ color: #ff0000; \}/);
});

test("不正な入力はすべて報告する", () => {
  assert.deepEqual(problems("{"), ["JSON として読み取れません"]);
  assert.deepEqual(problems("[]"), ["最上位はオブジェクトにしてください"]);
  const list = problems(JSON.stringify({
    format: "other", version: 2, type: "sepia", extra: 1,
    colors: { accent: "red", bogus: "#000000" },
    decorations: { bold: { fontWeight: 750, color: "url(x)" }, highlight: {} },
  }));
  for (const expected of ["format", "version", "type", "extra", "colors.accent", "colors.bogus",
    "decorations.bold.fontWeight", "decorations.bold.color", "decorations.highlight"]) {
    assert.ok(list.some(line => line.startsWith(expected)), expected);
  }
});

test("装飾を CSS に変換し、CSS の記述は埋め込めない", () => {
  const { decorations } = parseTheme(theme({
    decorations: { inlineCode: { fontFamily: 'Fira "Code"', borderRadius: 4, backgroundColor: "transparent" } },
  }));
  assert.match(decorationCss(decorations),
    /background-color: transparent; font-family: "Fira \\"Code\\""; border-radius: 4px;/);
  assert.ok(problems(theme({ colors: { accent: "red; } body { display: none" } })).length);
  assert.ok(problems(theme({ decorations: { link: { fontFamily: "a\n}" } } })).length);
  assert.equal(decorationCss({ bold: { color: "red; }" }, link: { zIndex: 1 } }), "");
});

test("同梱のサンプルを読み込める", () => {
  const source = json("../examples/theme.json");
  const sample = parseTheme(source);
  assert.equal(sample.name, "夜の読書");
  assert.equal(sample.type, "dark");
  assert.equal(Object.keys(sample.decorations).length, 8);
  assert.deepEqual(parseTheme(source.replace('"poem-theme"', '"narrative-theme"')), sample);
});

test("読み込んだテーマは組み込みテーマと同じ一覧に追加する", () => {
  const names = themeList(builtins, []).map(item => item.name);
  assert.deepEqual(names, [
    "ペーパー", "セピア", "ミッドナイト", "ダーク", "リボン", "リネン", "ローズバス", "モード", "こたつ", "あの夏",
  ]);
  let { userThemes, item } = addUserTheme([], names, theme({ name: "ペーパー" }), "file", "user-a");
  assert.equal(item.name, "ペーパー (2)");
  ({ userThemes } = addUserTheme(userThemes, [...names, item.name], theme({}), "夜", "user-b"));
  const list = themeList(builtins, userThemes);
  assert.deepEqual(list.map(entry => [entry.id, entry.builtin]), [
    ...builtinThemeIds.map(id => [id, true]), ["user-a", false], ["user-b", false],
  ]);
  assert.equal(list.at(-1).name, "夜");
  assert.throws(() => addUserTheme(userThemes, names, "{", "x", "user-c"), ThemeError);
});

test("使うテーマを選ぶ", () => {
  const settings = readSettings(null, builtinThemeIds);
  assert.equal(activeThemeId(settings, false), "paper");
  assert.equal(activeThemeId(settings, true), "midnight");
  assert.equal(selectTheme(settings, "user-a", "dark").preferredDarkColorTheme, "user-a");
  const fixed = { ...settings, autoDetectColorScheme: false, colorTheme: "sepia" };
  assert.equal(activeThemeId(fixed, true), "sepia");
  assert.equal(selectTheme(fixed, "user-a", "dark").colorTheme, "user-a");
});

test("読み込んだテーマを削除して元に戻せる", () => {
  const userThemes = [{ id: "user-a", name: "A", source: theme({ type: "dark" }) }];
  const settings = {
    ...defaultSettings, colorTheme: "user-a", preferredDarkColorTheme: "user-a",
    colorCustomizations: { "user-a": { accent: "#000000" }, paper: { accent: "#111111" } },
  };
  const result = removeUserTheme(userThemes, settings, "user-a", "dark");
  assert.deepEqual(result.userThemes, []);
  assert.equal(result.settings.colorTheme, "midnight");
  assert.equal(result.settings.preferredDarkColorTheme, "midnight");
  assert.deepEqual(result.settings.colorCustomizations, { paper: { accent: "#111111" } });
  const restored = restoreUserTheme(result.userThemes, result.settings, result.removed);
  assert.deepEqual(restored.userThemes, userThemes);
  assert.deepEqual(restored.settings, settings);
  assert.equal(removeUserTheme(userThemes, settings, "paper", "light"), null);
});

test("壊れた保存内容は読み飛ばす", () => {
  const themes = readUserThemes([
    null, { id: "paper", name: "X", source: theme({}) }, { id: "x", name: " ", source: theme({}) },
    { id: "y", name: "Y", source: "{" }, { id: "z", name: "Z", source: theme({}) }, { id: "z", name: "重複", source: theme({}) },
  ]);
  assert.deepEqual(themes.map(item => item.id), ["z"]);
  const settings = readSettings({ colorTheme: "gone", fontSize: 999, colorCustomizations: { gone: { accent: "#000000" } } },
    builtinThemeIds);
  assert.equal(settings.colorTheme, "paper");
  assert.equal(settings.fontSize, 28);
  assert.deepEqual(settings.colorCustomizations, {});
});

test("旧設定（配色プリセット）から移行する", () => {
  const system = migrateLegacySettings({ preset: "system", accent: "#123456", fontSize: 18, quoteBar: "#000000" });
  assert.equal(system.autoDetectColorScheme, true);
  assert.equal(system.fontSize, 18);
  assert.deepEqual(system.colorCustomizations, {
    paper: { accent: "#123456", "quote.border": "#000000" },
    midnight: { accent: "#123456", "quote.border": "#000000" },
  });
  const sepia = migrateLegacySettings({ preset: "sepia" });
  assert.equal(sepia.autoDetectColorScheme, false);
  assert.equal(sepia.colorTheme, "sepia");
  assert.deepEqual(sepia.colorCustomizations, {});
  assert.equal(migrateLegacySettings(null), null);
});

test("装飾ごとに使えるプロパティを限る", () => {
  const { decorations } = parseTheme(theme({
    decorations: { emphasis: { textEmphasisStyle: "open sesame", textEmphasisColor: "#ff0000" }, ruby: { color: "#00ff00" } },
  }));
  const css = decorationCss(decorations);
  assert.match(css, /\.note-dots[^{]*\{ text-emphasis-style: open sesame; text-emphasis-color: #ff0000; \}/);
  assert.match(css, /\.note-ruby[^{]*\{ color: #00ff00; \}/);
  const list = problems(theme({ decorations: { bold: { borderRadius: 2, textEmphasisStyle: "dot" }, emphasis: { textEmphasisStyle: "star" } } }));
  for (const expected of ["decorations.bold.borderRadius", "decorations.bold.textEmphasisStyle", "decorations.emphasis.textEmphasisStyle"]) {
    assert.ok(list.some(line => line.startsWith(expected)), expected);
  }
  assert.equal(decorationCss({ bold: { borderRadius: 2 } }), "");
});

test("引用とコードブロックの行の高さを旧設定から引き継ぐ", () => {
  const settings = migrateLegacySettings({ preset: "paper", quoteHeight: 30, codeHeight: 99 });
  assert.equal(settings.quoteHeight, 30);
  assert.equal(settings.codeHeight, 56);
  assert.equal(readSettings(null, builtinThemeIds).codeHeight, 22);
});
