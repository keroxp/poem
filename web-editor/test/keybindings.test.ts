import assert from "node:assert/strict";
import test from "node:test";
import {
  assignable, canonical, commands, conflict, createBindings, eventKey, formatKey, lookupTable, readOverrides, recordedKey,
  reservedKey, resetConflict, dropDuplicates, keyParts, acceleratorFor,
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

test("エディタの固定キーには割り当てられない(Mod は Mac で ⌘、他で Ctrl)", () => {
  for (const key of ["Mod-x", "Mod-c", "Mod-v", "Mod-a", "Mod-q"]) {
    assert.equal(reservedKey(key, true), true, key);
    assert.equal(reservedKey(key, false), true, key);
  }
  assert.equal(reservedKey("Ctrl-z", true), false);
  assert.equal(reservedKey("Mod-Shift-s", false), false);
  assert.equal(reservedKey("Mod-Alt-b", false), false);
  assert.equal(reservedKey("Mod-z", true), false);
  assert.equal(reservedKey("Mod-Shift-x", true), false);
});

test("既定のキーは固定キーと重ならない", () => {
  for (const mac of [true, false]) {
    for (const command of commands) for (const key of command.keys) assert.equal(reservedKey(key, mac), false, `${command.id} ${key}`);
  }
});

test("保存された上書きでも固定キーは読み込まない", () => {
  assert.deepEqual(readOverrides({ italic: ["Mod-x", "Mod-j"], bold: ["Mod-Alt-z"], underline: ["Mod-c"] }), { italic: ["Mod-j"], bold: ["Mod-Alt-z"], underline: [] });
});

test("表示用の文字列にする", () => {
  assert.equal(formatKey("Mod-Shift-e", true), "⇧⌘E");
  assert.equal(formatKey("Mod-Shift-e", false), "Ctrl+Shift+E");
  assert.equal(formatKey("Alt-ArrowUp", false), "Alt+↑");
  assert.equal(formatKey("Mod-Tab", true), "⌘⇥");
  assert.equal(formatKey("Mod-Tab", false), "Ctrl+Tab");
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

test("初期値が別のコマンドと重複するなら戻せない", () => {
  const [a, b] = commands;
  const overrides = { [a!.id]: [], [b!.id]: [a!.keys[0]!] };
  assert.equal(resetConflict(a!.id, overrides)?.id, b!.id);
  assert.equal(resetConflict(b!.id, overrides), undefined);
});

test("保存データの重複は先に定義されたコマンドを残して取り除く", () => {
  const [a, b] = commands;
  const key = b!.keys[0]!;
  const result = dropDuplicates({ [a!.id]: [key], [b!.id]: [key] });
  assert.deepEqual(result[a!.id], [key]);
  assert.deepEqual(result[b!.id], []);
});

test("上書きが別コマンドの既定キーと重なるとき、既定キー側を外す", () => {
  const bold = commands.find(command => command.id === "bold")!;
  const result = dropDuplicates({ indent: [bold.keys[0]!] });
  assert.deepEqual(result.indent, [bold.keys[0]!]);
  assert.deepEqual(result.bold, []);
});

test("キーを修飾キーと本体に分けて表示する", () => {
  assert.deepEqual(keyParts("Mod-Shift-e", true), ["⇧", "⌘", "E"]);
  assert.deepEqual(keyParts("Mod-Shift-e", false), ["Ctrl", "Shift", "E"]);
  assert.deepEqual(keyParts("Alt-ArrowUp", false), ["Alt", "↑"]);
});

test("メニュー用のキーは、Mac では Cmd、それ以外では Ctrl にする", () => {
  assert.equal(acceleratorFor("Mod-,", true), "Cmd+,");
  assert.equal(acceleratorFor("Mod-,", false), "Ctrl+,");
  assert.equal(acceleratorFor("Mod-Shift-z", false), "Ctrl+Shift+Z");
  assert.equal(acceleratorFor("Mod-1", true), "Cmd+1");
});

test("既定のキーと重なったときは、ユーザーの割り当てを残す", () => {
  const overrides = { "sidebar-left": ["Mod-n"] };
  assert.equal(lookupTable(overrides, true).get("meta-n"), "sidebar-left");
  assert.deepEqual(dropDuplicates(overrides, true)["new-note"], []);
  assert.deepEqual(dropDuplicates(overrides, true)["sidebar-left"], ["Mod-n"]);
});
