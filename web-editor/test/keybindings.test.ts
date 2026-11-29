import assert from "node:assert/strict";
import test from "node:test";
import {
  assignable, canonical, commands, conflict, createBindings, eventKey, formatKey, lookupTable, readOverrides, recordedKey,
} from "../src/keybindings.ts";

const event = (code: string, key: string, mods: Partial<KeyboardEvent> = {}) => ({ code, key, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...mods });
const memory = () => {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  };
};

test("既定のキーは重複しない", () => {
  for (const mac of [true, false]) {
    const names = commands.flatMap(command => command.keys.map(key => canonical(key, mac)));
    assert.equal(new Set(names).size, names.length);
  }
});

test("キーの表記を修飾キーの順序と大文字小文字によらず比べられる", () => {
  assert.equal(canonical("Shift-Mod-E", true), canonical("Mod-Shift-e", true));
  assert.equal(canonical("Mod-k", true), "meta-k");
  assert.equal(canonical("Mod-k", false), "ctrl-k");
});

test("キーイベントを canonical 形式にして、レイアウトに依らずコードで比べる", () => {
  assert.equal(eventKey(event("KeyB", "∫", { metaKey: true, altKey: true })), "alt-meta-b");
  assert.equal(eventKey(event("Shift", "Shift", { shiftKey: true })), null);
  assert.equal(lookupTable({}, true).get(eventKey(event("BracketRight", "]", { metaKey: true }))!), "indent");
});

test("記録したキーは Mod を使う保存形式になる", () => {
  assert.equal(recordedKey(event("KeyE", "E", { metaKey: true, shiftKey: true }), true), "Shift-Mod-e");
  assert.equal(recordedKey(event("KeyE", "E", { ctrlKey: true, shiftKey: true }), false), "Shift-Mod-e");
  assert.equal(recordedKey(event("KeyC", "c", { ctrlKey: true, metaKey: true }), true), "Ctrl-Mod-c");
});

test("文字入力と衝突するキーは割り当てられない", () => {
  assert.equal(assignable("a"), false);
  assert.equal(assignable("Shift-a"), false);
  assert.equal(assignable("F5"), true);
  assert.equal(assignable("Mod-a"), true);
  assert.equal(assignable("Alt-Shift-ArrowUp"), true);
});

test("表示用の文字列にする", () => {
  assert.equal(formatKey("Mod-Shift-e", true), "⇧⌘E");
  assert.equal(formatKey("Mod-Shift-e", false), "Ctrl+Shift+E");
  assert.equal(formatKey("Alt-ArrowUp", true), "⌥↑");
});

test("上書きは不正な項目を捨て、重複と数を整える", () => {
  assert.deepEqual(readOverrides({ italic: ["Mod-j", "Mod-j", "a", 3], nope: ["Mod-x"], link: "Mod-k" }), { italic: ["Mod-j"] });
  assert.deepEqual(readOverrides(null), {});
});

test("別のコマンドが使っているキーを見つける", () => {
  assert.equal(conflict("italic", "Mod-u", {}, true)!.id, "underline");
  assert.equal(conflict("italic", "Mod-i", {}, true), undefined);
  assert.equal(conflict("italic", "Mod-u", { underline: [] }, true), undefined);
});

test("割り当ての変更は保存され、解除と初期値に戻すができる", () => {
  const storage = memory();
  const bindings = createBindings(storage);
  let notified = 0;
  bindings.subscribe(() => notified++);
  bindings.set("italic", ["Mod-Alt-i"]);
  assert.equal(bindings.match(event("KeyI", "i", { ctrlKey: true, altKey: true })) ?? bindings.match(event("KeyI", "i", { metaKey: true, altKey: true })), "italic");
  assert.equal(bindings.match(event("KeyI", "i", { ctrlKey: true })), undefined);
  assert.equal(createBindings(storage).customized("italic"), true);
  bindings.set("underline", []);
  assert.deepEqual(bindings.keys("underline"), []);
  bindings.reset("italic");
  assert.equal(bindings.customized("italic"), false);
  bindings.resetAll();
  assert.equal(bindings.anyCustomized(), false);
  assert.equal(storage.getItem("poem-editor-keybindings-v1"), null);
  assert.equal(notified, 4);
});
