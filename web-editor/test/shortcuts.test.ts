import assert from "node:assert/strict";
import test from "node:test";
import { inFieldOutsideEditor, modalOpen, shortcutsBlocked, tabDigit } from "../src/shortcuts.ts";

const key = (code: string, mods: Partial<Record<"altKey" | "shiftKey" | "metaKey" | "ctrlKey", boolean>> = {}) =>
  ({ code, altKey: false, shiftKey: false, metaKey: false, ctrlKey: false, ...mods });
// document の代わり。dialog[open] があるかだけを返す。
const doc = (open: boolean) => ({ querySelector: (selector: string) => open && selector === "dialog[open]" ? {} : null });
// 要素の代わり。祖先に当たるセレクタの集合を持つ。
const element = (...matches: string[]) => ({ closest: (selector: string) => matches.includes(selector) ? {} : null });

test("ダイアログを開いているあいだと IME の変換中は、ショートカットを止める", () => {
  assert.equal(modalOpen(doc(true)), true);
  assert.equal(modalOpen(doc(false)), false);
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
  const field = "input, textarea, [contenteditable]";
  assert.equal(inFieldOutsideEditor(element(field)), true);
  assert.equal(inFieldOutsideEditor(element(field, ".cm-editor")), false); // エディタ本文(contenteditable)
  assert.equal(inFieldOutsideEditor(element()), false);
  assert.equal(inFieldOutsideEditor(null), false);
  assert.equal(inFieldOutsideEditor({}), false); // Window など closest を持たない対象
});
