import assert from "node:assert/strict";
import test from "node:test";
import { designFields, themeListState } from "../src/design-view.ts";
import type { ListedTheme } from "../src/theme.ts";

const theme = (id: string, name: string, builtin: boolean, type: "light" | "dark" = "light") => ({ id, name, builtin, type }) as ListedTheme;

test("配色・形・文字組みの入力欄を、設定項目の定義から作る", () => {
  const { colors, shapes, groups } = designFields();
  assert.deepEqual(colors.map(field => field.key), ["background", "foreground", "accent"]);
  assert.ok(colors.every(field => field.kind === "color" && field.color));
  assert.ok(shapes.length > 0 && shapes.every(field => field.kind === "shape" && field.max));
  assert.ok(!shapes.some(field => field.key === "explorerSplitGap"));
  assert.deepEqual(groups.map(group => group.name), ["本文", "見出し", "引用", "コードブロック"]);
  const body = groups[0]!.fields.find(field => field.key === "fontSize")!;
  assert.deepEqual([body.kind, body.min, body.max, body.step], ["number", "11", "28", "1"]);
  const font = groups[0]!.fields.find(field => field.key === "bodyFont")!;
  assert.equal(font.list, "editor-font-suggestions");
  assert.equal(font.min, undefined);
  assert.equal(body.list, undefined);
  assert.ok(colors.every(field => field.max === undefined && field.placeholder === undefined));
  assert.ok(shapes.every(field => field.step === undefined));
});

test("組み込みだけのときは、読み込んだテーマの欄を出さない", () => {
  const state = themeListState([theme("light", "ライト", true), theme("dark", "ダーク", true, "dark")]);
  assert.deepEqual(state.builtin, [{ id: "light", name: "ライト" }, { id: "dark", name: "ダーク" }]);
  assert.equal(state.installedHidden, true);
  assert.equal(state.emptyHidden, false);
  assert.deepEqual(state.userThemes, []);
});

test("読み込んだテーマは種類と削除の名前つきの行になる", () => {
  const state = themeListState([theme("light", "ライト", true), theme("user-1", "夜", false, "dark")]);
  assert.equal(state.installedHidden, false);
  assert.equal(state.emptyHidden, true);
  assert.deepEqual(state.userThemes, [{ id: "user-1", name: "夜", typeText: "ダーク", label: "「夜」を削除" }]);
  assert.deepEqual(state.installed, [{ id: "user-1", name: "夜" }]);
});
