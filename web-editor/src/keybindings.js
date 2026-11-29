// カスタマイズできるキーボードショートカットの定義と、キー表記の正規化。
// キーは CodeMirror 形式("Mod-Shift-e", "Alt-ArrowUp")で持つ。Mod は macOS では ⌘、他では Ctrl。

export const storageKey = "poem-editor-keybindings-v1";

export const commands = [
  { id: "indent", group: "ブロック", label: "インデントを深くする", keys: ["Mod-]", "Ctrl-ArrowRight"] },
  { id: "outdent", group: "ブロック", label: "インデントを浅くする", keys: ["Mod-[", "Ctrl-ArrowLeft"] },
  { id: "move-up", group: "ブロック", label: "ブロックを上へ移動", keys: ["Alt-ArrowUp", "Ctrl-ArrowUp"] },
  { id: "move-down", group: "ブロック", label: "ブロックを下へ移動", keys: ["Alt-ArrowDown", "Ctrl-ArrowDown"] },
  { id: "duplicate-up", group: "ブロック", label: "ブロックを上に複製", keys: ["Alt-Shift-ArrowUp"] },
  { id: "duplicate", group: "ブロック", label: "ブロックを下に複製", keys: ["Alt-Shift-ArrowDown"] },
  { id: "kind", group: "ブロック", label: "種類を切り替える", keys: ["Alt-Tab"] },
  { id: "kind-back", group: "ブロック", label: "種類を逆順に切り替える", keys: ["Alt-Shift-Tab"] },
  { id: "command-enter", group: "ブロック", label: "現在の行の下に新しい行を挿入", keys: ["Mod-Enter"] },
  { id: "insert-code", group: "ブロック", label: "コードブロックを挿入", keys: ["Ctrl-Meta-c", "Ctrl-Alt-c"] },
  { id: "italic", group: "文字装飾", label: "斜体", keys: ["Mod-i"] },
  { id: "underline", group: "文字装飾", label: "下線", keys: ["Mod-u"] },
  { id: "emphasis", group: "文字装飾", label: "傍点", keys: ["Mod-Shift-e"] },
  { id: "ruby", group: "文字装飾", label: "ルビを編集", keys: ["Mod-Shift-r"] },
  { id: "link", group: "文字装飾", label: "リンクを編集", keys: ["Mod-k"] },
  { id: "grow", group: "選択", label: "単語を選択・広げる", keys: ["Mod-d"] },
  { id: "grow-back", group: "選択", label: "単語の選択を縮める", keys: ["Mod-Shift-d"] },
  { id: "line", group: "選択", label: "行を選択・広げる", keys: ["Mod-l"] },
  { id: "line-back", group: "選択", label: "行の選択を縮める", keys: ["Mod-Shift-l"] },
  { id: "sidebar-left", group: "表示", label: "左サイドバーを開閉", keys: ["Mod-b"] },
  { id: "sidebar-right", group: "表示", label: "右サイドバーを開閉", keys: ["Mod-Alt-b"] },
  { id: "bottom-panel", group: "表示", label: "下パネルを開閉", keys: ["Mod-j"] },
];

export const groupNames = [...new Set(commands.map(command => command.group))];

const modifierNames = {
  alt: "alt", option: "alt", ctrl: "ctrl", control: "ctrl", meta: "meta", cmd: "meta", command: "meta",
  shift: "shift", mod: "mod",
};
const modifierOrder = ["ctrl", "alt", "shift", "meta"];

export const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

// 修飾キーを固定順に並べた、比較用の文字列にする。
export function canonical(key, mac = isMac()) {
  const mods = new Set();
  let rest = String(key);
  for (;;) {
    const match = /^([A-Za-z]+)-(?=.)/.exec(rest);
    const name = match && modifierNames[match[1].toLowerCase()];
    if (!name) break;
    mods.add(name === "mod" ? (mac ? "meta" : "ctrl") : name);
    rest = rest.slice(match[0].length);
  }
  const base = rest.toLowerCase();
  return [...modifierOrder.filter(name => mods.has(name)), base].join("-");
}

const codeNames = {
  BracketLeft: "[", BracketRight: "]", Comma: ",", Period: ".", Slash: "/", Semicolon: ";",
  Quote: "'", Minus: "-", Equal: "=", Backquote: "`", Backslash: "\\", Space: "Space",
};
const modifierKeys = new Set(["Shift", "Control", "Alt", "Meta", "AltGraph", "CapsLock", "Fn"]);

function baseKey(event) {
  if (/^Key[A-Z]$/.test(event.code)) return event.code.slice(3).toLowerCase();
  if (/^Digit\d$/.test(event.code)) return event.code.slice(5);
  return codeNames[event.code] ?? event.key;
}

// キーイベントを canonical 形式にする。修飾キーだけのときは null。
export function eventKey(event) {
  if (modifierKeys.has(event.key)) return null;
  const mods = [];
  if (event.ctrlKey) mods.push("Ctrl");
  if (event.altKey) mods.push("Alt");
  if (event.shiftKey) mods.push("Shift");
  if (event.metaKey) mods.push("Meta");
  return canonical([...mods, baseKey(event)].join("-"), false);
}

// 記録したキーを保存用の表記(Mod を使う形)にする。
export function recordedKey(event, mac = isMac()) {
  if (modifierKeys.has(event.key)) return null;
  const mods = [];
  if (mac ? event.ctrlKey : false) mods.push("Ctrl");
  if (event.altKey) mods.push("Alt");
  if (event.shiftKey) mods.push("Shift");
  if (mac ? event.metaKey : event.ctrlKey) mods.push("Mod");
  if (!mac && event.metaKey) mods.push("Meta");
  return [...mods, baseKey(event)].join("-");
}

// 文字入力と衝突する、修飾キーなしのキーは割り当てられない。
export function assignable(key) {
  const parts = canonical(key, false).split("-");
  const base = parts.at(-1);
  const mods = parts.length - 1;
  if (mods === 0) return /^(f\d+|escape)$/.test(base) ? base !== "escape" : false;
  if (mods === 1 && parts[0] === "shift") return base.length > 1 && !/^(space)$/.test(base);
  return true;
}

export function formatKey(key, mac = isMac()) {
  const parts = canonical(key, mac).split("-");
  const base = parts.pop();
  const names = mac
    ? { ctrl: "⌃", alt: "⌥", shift: "⇧", meta: "⌘" }
    : { ctrl: "Ctrl", alt: "Alt", shift: "Shift", meta: "Win" };
  const symbols = {
    arrowup: "↑", arrowdown: "↓", arrowleft: "←", arrowright: "→", enter: "Enter", tab: "Tab",
    space: "Space", backspace: "Backspace", delete: "Delete", escape: "Esc",
  };
  const label = symbols[base] ?? (base.length === 1 ? base.toUpperCase() : base[0].toUpperCase() + base.slice(1));
  const mods = parts.map(name => names[name]);
  return mac ? [...mods, label].join("") : [...mods, label].join("+");
}

// 保存された上書きを読み取る。コマンドごとに、キーの配列(空配列は割り当てなし)。
export function readOverrides(raw) {
  const known = new Set(commands.map(command => command.id));
  const result = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return result;
  for (const [id, keys] of Object.entries(raw)) {
    if (!known.has(id) || !Array.isArray(keys)) continue;
    const valid = keys.filter(key => typeof key === "string" && key && assignable(key));
    result[id] = [...new Set(valid)].slice(0, 4);
  }
  return result;
}

export function keysFor(id, overrides) {
  return overrides[id] ?? commands.find(command => command.id === id).keys;
}

// canonical キー → コマンド ID の表。同じキーが重複したときは先に定義されたコマンドを優先する。
export function lookupTable(overrides, mac = isMac()) {
  const table = new Map();
  for (const command of commands) {
    for (const key of keysFor(command.id, overrides)) {
      const name = canonical(key, mac);
      if (!table.has(name)) table.set(name, command.id);
    }
  }
  return table;
}

// key を id に割り当てたとき、すでにそのキーを使っている別のコマンド。
export function conflict(id, key, overrides, mac = isMac()) {
  const name = canonical(key, mac);
  return commands.find(command => command.id !== id
    && keysFor(command.id, overrides).some(other => canonical(other, mac) === name));
}

export function createBindings(storage = globalThis.localStorage) {
  let overrides = {};
  try { overrides = readOverrides(JSON.parse(storage.getItem(storageKey))); } catch {}
  let table = lookupTable(overrides);
  const listeners = new Set();
  const commit = next => {
    overrides = next;
    table = lookupTable(overrides);
    if (Object.keys(overrides).length) storage.setItem(storageKey, JSON.stringify(overrides));
    else storage.removeItem(storageKey);
    for (const listener of listeners) listener();
  };
  return {
    keys: id => keysFor(id, overrides),
    customized: id => id in overrides,
    anyCustomized: () => Object.keys(overrides).length > 0,
    // イベントに割り当てられたコマンド ID。なければ undefined。
    match: event => {
      const key = eventKey(event);
      return key ? table.get(key) : undefined;
    },
    conflict: (id, key) => conflict(id, key, overrides),
    set(id, keys) { commit({ ...overrides, [id]: keys }); },
    reset(id) {
      const { [id]: _removed, ...rest } = overrides;
      commit(rest);
    },
    resetAll() { commit({}); },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
  };
}

// CodeMirror 形式のキーを Electron のアクセラレータ表記にする。
export function acceleratorFor(key) {
  const parts = canonical(key, true).split("-");
  const base = parts.pop();
  const names = { ctrl: "Ctrl", alt: "Alt", shift: "Shift", meta: "Cmd" };
  const keys = { arrowup: "Up", arrowdown: "Down", arrowleft: "Left", arrowright: "Right", enter: "Return", tab: "Tab", space: "Space" };
  const label = keys[base] ?? (base.length === 1 ? base.toUpperCase() : base[0].toUpperCase() + base.slice(1));
  return [...parts.map(name => names[name]), label].join("+");
}
