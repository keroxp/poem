import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  addUserTheme, baseColorKeys, builtinThemeIds, colorVariables, decorationTargets, decorationCss, defaultColors, defaultSettings, fontCss,
  parseTheme, readSettings, readUserThemes, removeUserTheme, resolveColors, resolveShape, restoreUserTheme, shapeDefaultsCss, shapeFields, ThemeError,
  themeCss, themeList, validateTheme,
} from "../src/theme.ts";
import type { ColorCustomizations, Theme } from "../src/theme.ts";

const json = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const builtins = Object.fromEntries(builtinThemeIds.map(id => [id, JSON.parse(json(`../src/themes/${id}.json`))]));
const theme = (extra?: object) => JSON.stringify({ format: "poem-theme", version: 1, type: "light", ...extra });
const problems = (source: string) => {
  try { parseTheme(source); } catch (error) { assert.ok(error instanceof ThemeError); return (error as ThemeError).problems; }
  assert.fail("エラーになるはずです");
};

test("省略した形状は設定UIと同じ既定値で出力し、CSS固有のfallbackに依存しない", () => {
  const parsed = parseTheme(theme());
  const resolved = resolveShape(parsed);
  assert.equal(resolved.controlRadius, 6);
  assert.equal(resolved.panelRadius, 8);
  assert.equal(resolved.dialogRadius, 14);
  assert.equal(resolved.overlayShadow, 6);
  const css = themeCss(parsed);
  const defaults = shapeDefaultsCss();
  for (const [key, field] of Object.entries(shapeFields)) {
    assert.equal(resolved[key], field.value);
    assert.ok(css.includes(`${field.css}: ${field.value}px;`));
    assert.ok(defaults.includes(`${field.css}: ${field.value}px;`));
  }
});

test("形状の既定値よりテーマと利用者設定を優先し、0pxと接続状態を保持する", () => {
  const parsed = parseTheme(theme({ shape: { controlRadius: 0, panelRadius: 8, explorerSplitGap: 0 } }));
  const resolved = resolveShape(parsed, { panelRadius: 0, borderWidth: 3, controlRadius: -1 });
  assert.equal(resolved.controlRadius, 0);
  assert.equal(resolved.panelRadius, 0);
  assert.equal(resolved.borderWidth, 3);
  assert.equal(resolved.explorerBorderWidth, 1);
  assert.match(themeCss(parsed), /--theme-explorer-connected: 1;/);
  assert.match(themeCss(parseTheme(theme())), /--theme-explorer-connected: 0;/);
  assert.match(themeCss(parsed, {}, { panelRadius: 0 }), /--theme-panel-radius: 0px;/);
});

test("dialogRadius が未指定で panelRadius だけ指定された保存済みの設定は、ダイアログの角丸も引き継ぐ", () => {
  assert.equal(resolveShape(parseTheme(theme({ shape: { panelRadius: 0 } }))).dialogRadius, 0);
  assert.equal(resolveShape(parseTheme(theme()), { panelRadius: 3 }).dialogRadius, 3);
  assert.equal(resolveShape(parseTheme(theme({ shape: { panelRadius: 0, dialogRadius: 10 } }))).dialogRadius, 10);
  assert.equal(resolveShape(parseTheme(theme())).dialogRadius, 14);
});

test("組み込みテーマは同じ JSON 形式で、全項目を書き、既定の配色と一致する", () => {
  for (const id of builtinThemeIds) {
    const parsed = validateTheme(builtins[id]);
    assert.deepEqual(Object.keys(parsed.colors), Object.keys(colorVariables), id);
    assert.deepEqual(Object.keys(builtins[id]!.decorations), Object.keys(decorationTargets), id);
  }
  const pick = (colors: Record<string, string>) => Object.fromEntries(baseColorKeys.map(key => [key, colors[key]]));
  assert.deepEqual(pick(builtins.paper!.colors), defaultColors.light);
  assert.deepEqual(pick(builtins.midnight!.colors), defaultColors.dark);
  // 全項目を書いても、要素の色は省略したときと同じく基本色を参照する。
  const { decorations, ...rest } = validateTheme(builtins.paper);
  assert.deepEqual(resolveColors(rest as Theme), resolveColors({ type: "light", colors: {} } as Theme));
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
  assert.equal(resolveColors(dark, { "quote.background": "#123456", bogus: "#000000" } as ColorCustomizations)["--editor-quote-background"], "#123456");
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
  assert.ok(problems(source.replace('"poem-theme"', '"narrative-theme"')).some(line => line.startsWith("format")));
  assert.equal(themeCss(validateTheme(builtins["night-reading"])), themeCss(sample));
});

test("読み込んだテーマは組み込みテーマと同じ一覧に追加する", () => {
  const names = themeList(builtins, []).map(item => item.name);
  assert.deepEqual(names, [
    "ペーパー", "セピア", "ミッドナイト", "ダーク", "リボン", "リネン", "ローズバス", "モード", "こたつ", "青凪",
    "8ビット", "文机", "夜の読書",
  ]);
  let { userThemes, item } = addUserTheme([], names, theme({ name: "ペーパー" }), "file", "user-a");
  assert.equal(item.name, "ペーパー (2)");
  ({ userThemes } = addUserTheme(userThemes, [...names, item.name], theme({}), "夜", "user-b"));
  const list = themeList(builtins, userThemes);
  assert.deepEqual(list.map(entry => [entry.id, entry.builtin]), [
    ...builtinThemeIds.map(id => [id, true]), ["user-a", false], ["user-b", false],
  ]);
  assert.equal(list.at(-1)!.name, "夜");
  assert.throws(() => addUserTheme(userThemes, names, "{", "x", "user-c"), ThemeError);
});

test("保存したテーマを使い、新規設定ではペーパーを使う", () => {
  assert.equal(readSettings({ colorTheme: "eight-bit" }, builtinThemeIds).colorTheme, "eight-bit");
  assert.equal(readSettings(null, builtinThemeIds).colorTheme, "paper");
});

test("読み込んだテーマを削除して元に戻せる", () => {
  const userThemes = [{ id: "user-a", name: "A", source: theme({ type: "dark" }) }];
  const settings = {
    ...defaultSettings, colorTheme: "user-a",
    colorCustomizations: { "user-a": { accent: "#000000" }, paper: { accent: "#111111" } },
    shapeCustomizations: { "user-a": { controlRadius: 0 }, paper: { borderWidth: 2 } },
  };
  const result = removeUserTheme(userThemes, settings, "user-a", "dark")!;
  assert.deepEqual(result.userThemes, []);
  assert.equal(result.settings.colorTheme, "midnight");
  assert.deepEqual(result.settings.colorCustomizations, { paper: { accent: "#111111" } });
  assert.deepEqual(result.settings.shapeCustomizations, { paper: { borderWidth: 2 } });
  const restored = restoreUserTheme(result.userThemes, result.settings, result.removed);
  assert.deepEqual(restored.userThemes, userThemes);
  assert.deepEqual(restored.settings, settings);
  assert.equal(removeUserTheme(userThemes, settings, "paper", "light"), null);
});

test("テーマごとの角丸と枠線を検証し、保存した値を装飾より優先する", () => {
  const parsed = parseTheme(theme({
    shape: { controlRadius: 0, borderWidth: 2 },
    decorations: { inlineCode: { borderRadius: 8 } },
  }));
  const settings = readSettings({
    shapeCustomizations: {
      paper: { inlineCodeRadius: 0, borderWidth: 3, panelRadius: "24px", codeBlockRadius: -1, other: 4 },
      missing: { controlRadius: 0 },
    },
  }, builtinThemeIds);
  assert.deepEqual(settings.shapeCustomizations, { paper: { inlineCodeRadius: 0, borderWidth: 3 } });
  assert.match(themeCss(parsed), /border-radius: 8px/);
  const css = themeCss(parsed, {}, settings.shapeCustomizations.paper);
  assert.match(css, /--theme-control-radius: 0px/);
  assert.match(css, /--theme-inline-code-radius: 0px/);
  assert.match(css, /--theme-border-width: 3px/);
  assert.doesNotMatch(css, /border-radius: 8px/);
  assert.ok(problems(theme({ shape: { panelRadius: 1.5 } })).some(line => line.startsWith("shape.panelRadius")));
  assert.ok(problems(theme({ shape: [] })).some(line => line.startsWith("shape:")));
});

test("テーマの既定フォントを順に適用し、設定で指定したフォントを優先する", () => {
  const bungo = validateTheme(builtins.bungo);
  assert.match(fontCss(bungo, "bodyFont"), /^"Hiragino Mincho ProN", "Yu Mincho", .*serif/);
  assert.match(fontCss(bungo, "bodyFont", "Georgia"), /^"Georgia", "Hiragino Mincho ProN"/);
  assert.equal(fontCss(bungo, "headingFont"), "var(--editor-body-font)");
  assert.equal(fontCss(bungo, "codeFont"), "var(--editor-system-mono)");
  const imported = parseTheme(theme({ fonts: { quoteFont: ['Fira "Code"', "monospace"] } }));
  assert.equal(fontCss(imported, "quoteFont"), String.raw`"Fira \"Code\"", monospace, var(--editor-body-font)`);
  assert.ok(problems(theme({ fonts: { bodyFont: "serif", codeFont: [42], unknown: ["serif"] } }))
    .filter(line => line.startsWith("fonts.")).length === 3);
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

test("保存した引用とコードブロックの行の高さを範囲内に収める", () => {
  const settings = readSettings({ quoteHeight: 30, codeHeight: 99 }, builtinThemeIds);
  assert.equal(settings.quoteHeight, 30);
  assert.equal(settings.codeHeight, 56);
  assert.equal(readSettings(null, builtinThemeIds).codeHeight, 22);
});

test("サイドバーの余白・間隔・枠線を shape で指定できる", () => {
  const parsed = parseTheme(theme({ shape: { explorerPadding: 8, explorerGap: 10, explorerBorderWidth: 0 } }));
  const css = themeCss(parsed);
  assert.match(css, /--theme-explorer-padding: 8px/);
  assert.match(css, /--theme-explorer-gap: 10px/);
  assert.match(css, /--theme-explorer-border-width: 0px/);
  assert.ok(problems(theme({ shape: { explorerPadding: 33 } })).some(line => line.startsWith("shape.explorerPadding")));
});
