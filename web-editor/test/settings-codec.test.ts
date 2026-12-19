import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseKeybindingsFile,
  parseNotationRulesFile,
  parseSettingsFile,
  parseThemeFiles,
  serializeKeybindingsFile,
  serializeNotationRulesFile,
  serializeSettingsFile,
} from "../src/settings-codec.ts";

test("parseThemeFiles は有効なテーマを採用し、壊れたテーマやサイズ超過のエラーを返す", () => {
  const validSource = JSON.stringify({
    format: "poem-theme",
    version: 1,
    name: "抹茶",
    type: "light",
    colors: { background: "#f2f5ef", accent: "#4d7c4a" },
  });
  const brokenSource = JSON.stringify({
    format: "poem-theme",
    version: 1,
    type: "neon",
    colors: { accent: "not-a-color" },
  });
  const { userThemes, statuses } = parseThemeFiles([
    { file: "matcha.json", id: "user:matcha", size: validSource.length, text: validSource },
    { file: "broken.json", id: "user:broken", size: brokenSource.length, text: brokenSource },
    { file: "huge.json", id: "user:huge", size: 300 * 1024, text: "" },
  ], ["ペーパー"]);

  assert.equal(userThemes.length, 1);
  assert.equal(userThemes[0]!.id, "user:matcha");
  assert.equal(userThemes[0]!.name, "抹茶");
  assert.equal(statuses["matcha.json"]!.ok, true);
  assert.equal(statuses["broken.json"]!.ok, false);
  assert.ok(statuses["broken.json"]!.problems.length >= 1);
  assert.equal(statuses["huge.json"]!.ok, false);
  assert.match(statuses["huge.json"]!.problems[0]!, /256KB/);
});

test("parseSettingsFile は正常な settings.json を読み込み、不正キーや範囲外を報告する", () => {
  const valid = JSON.stringify({
    version: 1,
    editor: {
      colorTheme: "user:matcha",
      fontSize: 16,
      lineHeight: 30,
      wrapWidth: 720,
      colorCustomizations: { "user:matcha": { accent: "#336633" } },
      shapeCustomizations: { "user:matcha": { controlRadius: 8 } },
    },
    window: { transparency: 30, fade: { easing: "ease-in-out", duration: 500 } },
    wallpaper: { enabled: false, layouts: {}, slideshow: { enabled: true, interval: 10, unit: "minutes", order: "random" } },
  });

  const okResult = parseSettingsFile(valid, ["paper", "user:matcha"]);
  assert.equal(okResult.status.ok, true);
  assert.equal(okResult.value?.editor.colorTheme, "user:matcha");
  assert.equal(okResult.value?.editor.fontSize, 16);
  assert.equal(okResult.value?.window.transparency, 30);
  assert.equal(okResult.value?.wallpaper.enabled, false);
  assert.equal(okResult.value?.wallpaper.slideshow.order, "random");

  // ラウンドトリップ確認
  const reserialized = serializeSettingsFile(okResult.value!);
  const reparsed = parseSettingsFile(reserialized, ["paper", "user:matcha"]);
  assert.equal(reparsed.status.ok, true);

  // 構文エラー時は value: null
  const syntaxError = parseSettingsFile("{ broken", ["paper"]);
  assert.equal(syntaxError.value, null);
  assert.equal(syntaxError.status.ok, false);

  // 未知キー・存在しないテーマ・範囲外数値・小数・不正レイアウトのエラー収集
  const invalid = parseSettingsFile(JSON.stringify({
    version: 2,
    unknownTop: true,
    editor: {
      colorTheme: "missing",
      fontSize: 999,
      colorCustomizations: { ghost: { accent: "#123456" } },
      shapeCustomizations: { paper: { controlRadius: 6.5 } },
    },
    window: { transparency: 150, fade: { easing: "linear", extra: 1 } },
    wallpaper: {
      layouts: { wp1: { fit: "stretch", x: 120, y: -5 } },
      slideshow: { enabled: "yes", interval: 1, unit: "seconds", order: "shuffle" },
    },
  }), ["paper"]);
  assert.notEqual(invalid.value, null);
  assert.equal(invalid.status.ok, false);
  assert.ok(invalid.status.problems.some(p => p.includes("version")));
  assert.ok(invalid.status.problems.some(p => p.includes("unknownTop")));
  assert.ok(invalid.status.problems.some(p => p.includes("colorTheme")));
  assert.ok(invalid.status.problems.some(p => p.includes("ghost")));
  assert.ok(invalid.status.problems.some(p => p.includes("controlRadius")));
  assert.ok(invalid.status.problems.some(p => p.includes("fontSize")));
});

test("parseKeybindingsFile はコマンドID・予約キーを検証する", () => {
  const ok = parseKeybindingsFile(serializeKeybindingsFile({ strike: ["Mod-Shift-x"], "heading-1": ["Mod-1"] }), true);
  assert.equal(ok.status.ok, true);
  assert.deepEqual(ok.value?.strike, ["Mod-Shift-x"]);

  const bad = parseKeybindingsFile(JSON.stringify({
    "unknown-cmd": ["Mod-1"],
    strike: ["Mod-z", "a", "Escape"],
  }), true);
  assert.equal(bad.status.ok, false);
  assert.ok(bad.status.problems.some(p => p.includes("unknown-cmd")));
  assert.ok(bad.status.problems.some(p => p.includes("予約キー")));
  assert.ok(bad.status.problems.some(p => p.includes("割り当てできません")));
});

test("parseNotationRulesFile はオブジェクト形式と配列形式の両方を受け付け、不正ルールを報告する", () => {
  const fromObject = parseNotationRulesFile(serializeNotationRulesFile([
    { actual: "シュミレーション", replacement: "シミュレーション" },
    { actual: "雰囲気", replacement: "ふんいき" },
  ]));
  assert.equal(fromObject.status.ok, true);
  assert.equal(fromObject.value?.length, 2);

  const fromArray = parseNotationRulesFile(JSON.stringify([{ actual: "こんにちわ", replacement: "こんにちは" }]));
  assert.equal(fromArray.status.ok, true);
  assert.equal(fromArray.value?.[0]?.replacement, "こんにちは");

  const invalid = parseNotationRulesFile(JSON.stringify({
    version: 1,
    rules: [
      { actual: "メモ", replacement: "メモ帳" }, // replacement に actual を含む
      { actual: "", replacement: "空" },
    ],
  }));
  assert.equal(invalid.status.ok, false);
  assert.equal(invalid.value?.length, 0);
  assert.equal(invalid.status.problems.length, 2);
});
