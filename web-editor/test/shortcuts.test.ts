import assert from "node:assert/strict";
import test from "node:test";
import { inFieldOutsideEditor, shortcutsBlocked } from "../src/shortcuts.ts";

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
