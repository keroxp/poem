import assert from "node:assert/strict";
import test from "node:test";
import { inFieldOutsideEditor, shortcutsBlocked, tabDigit } from "../src/shortcuts.ts";

const key = (code: string, mods: Partial<Record<"altKey" | "shiftKey" | "metaKey" | "ctrlKey", boolean>> = {}) =>
  ({ code, altKey: false, shiftKey: false, metaKey: false, ctrlKey: false, ...mods });
// ダイアログが開いているかの代わり。
const doc = (open: boolean) => () => open;
// 要素の代わり。
const element = (tagName: string, classes: string[] = [], isContentEditable = false) =>
  ({ tagName, isContentEditable, classList: { contains: (name: string) => classes.includes(name) } });

test("ダイアログを開いているあいだと IME の変換中は、ショートカットを止める", () => {
    assert.equal(shortcutsBlocked({ isComposing: false }, doc(false)), false);
  assert.equal(shortcutsBlocked({ isComposing: true }, doc(false)), true);
  assert.equal(shortcutsBlocked({ isComposing: false }, doc(true)), true);
});

test("タブを選ぶキーは、Mac では ⌘+数字、それ以外では Ctrl+数字", () => {
  assert.equal(tabDigit(key("Digit3", { metaKey: true }), true), 3);
  assert.equal(tabDigit(key("Digit0", { metaKey: true }), true), 0);
  assert.equal(tabDigit(key("Digit3", { ctrlKey: true }), false), 3);
  assert.equal(tabDigit(key("Digit3", { ctrlKey: true }), true), undefined);
  assert.equal(tabDigit(key("Digit3", { metaKey: true }), false), undefined);
});

test("Alt・Shift・両方の修飾キー・数字以外は、タブを選ぶキーにしない", () => {
  assert.equal(tabDigit(key("Digit3", { metaKey: true, altKey: true }), true), undefined);
  assert.equal(tabDigit(key("Digit3", { metaKey: true, shiftKey: true }), true), undefined);
  assert.equal(tabDigit(key("Digit3", { metaKey: true, ctrlKey: true }), true), undefined);
  assert.equal(tabDigit(key("Numpad3", { metaKey: true }), true), undefined);
  assert.equal(tabDigit(key("KeyA", { metaKey: true }), true), undefined);
});

test("エディタ外の入力欄ではキーを奪わない", () => {
  assert.equal(inFieldOutsideEditor(element("INPUT")), true);
  assert.equal(inFieldOutsideEditor(element("TEXTAREA")), true);
  assert.equal(inFieldOutsideEditor(element("DIV", [], true)), true);
  assert.equal(inFieldOutsideEditor(element("DIV", ["cm-content"], true)), false); // エディタ本文(contenteditable)
  assert.equal(inFieldOutsideEditor(element("INPUT", ["find-input"])), false); // 本文の中の検索・置換バー
  assert.equal(inFieldOutsideEditor(element("BUTTON")), false);
  assert.equal(inFieldOutsideEditor(null), false);
  assert.equal(inFieldOutsideEditor({}), false); // Window など要素でない対象
});
