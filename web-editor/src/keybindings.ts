// カスタマイズできるキーボードショートカットの定義と、キー表記の正規化。
// キーは CodeMirror 形式("Mod-Shift-e", "Alt-ArrowUp")で持つ。Mod は macOS では ⌘、他では Ctrl。

export const storageKey = "poem-editor-keybindings-v1";

export interface Command { id: string; group: string; label: string; keys: string[] }
export type Overrides = Record<string, string[]>;
type KeyLike = Pick<KeyboardEvent, "code" | "key" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">;

export const commands: Command[] = [
  { id: "indent", group: "ブロック", label: "インデントを深くする", keys: ["Mod-]", "Ctrl-ArrowRight"] },
  { id: "outdent", group: "ブロック", label: "インデントを浅くする", keys: ["Mod-[", "Ctrl-ArrowLeft"] },
  { id: "move-up", group: "ブロック", label: "ブロックを上へ移動", keys: ["Alt-ArrowUp", "Ctrl-ArrowUp"] },
  { id: "move-down", group: "ブロック", label: "ブロックを下へ移動", keys: ["Alt-ArrowDown", "Ctrl-ArrowDown"] },
  { id: "duplicate-up", group: "ブロック", label: "ブロックを上に複製", keys: ["Alt-Shift-ArrowUp"] },
  { id: "duplicate", group: "ブロック", label: "ブロックを下に複製", keys: ["Alt-Shift-ArrowDown"] },
  { id: "kind", group: "ブロック", label: "種類を切り替える", keys: ["Alt-Tab"] },
  { id: "kind-back", group: "ブロック", label: "種類を逆順に切り替える", keys: ["Alt-Shift-Tab"] },
  { id: "insert-code", group: "ブロック", label: "コードブロックを挿入", keys: ["Ctrl-Meta-c", "Ctrl-Alt-c"] },
  { id: "code", group: "ブロック", label: "コードブロックを切り替える", keys: [] },
  { id: "quote", group: "ブロック", label: "引用を切り替える", keys: [] },
  { id: "heading-1", group: "ブロック", label: "見出し1を切り替える", keys: [] },
  { id: "heading-2", group: "ブロック", label: "見出し2を切り替える", keys: [] },
  { id: "heading-3", group: "ブロック", label: "見出し3を切り替える", keys: [] },
  { id: "bullet-list", group: "ブロック", label: "箇条書きを切り替える", keys: [] },
  { id: "numbered-list", group: "ブロック", label: "番号付きリストを切り替える", keys: [] },
  { id: "insert-line-below", group: "ブロック", label: "下に行を挿入", keys: ["Mod-Enter"] },
  { id: "toggle-prose", group: "ブロック", label: "アウトライン・文章モードを切り替える", keys: ["Mod-p"] },
  { id: "undo", group: "編集", label: "取り消す", keys: ["Mod-z"] },
  { id: "redo", group: "編集", label: "やり直す", keys: ["Mod-Shift-z", "Mod-y"] },
  { id: "find", group: "検索", label: "検索", keys: ["Mod-f"] },
  { id: "replace", group: "検索", label: "置換", keys: ["Mod-Alt-f"] },
  { id: "find-next", group: "検索", label: "次を検索", keys: ["Mod-g"] },
  { id: "find-prev", group: "検索", label: "前を検索", keys: ["Mod-Shift-g"] },
  { id: "replace-all", group: "検索", label: "すべて置換", keys: ["Mod-Alt-Enter"] },
  { id: "bold", group: "文字装飾", label: "太字", keys: ["Mod-b"] },
  { id: "italic", group: "文字装飾", label: "斜体", keys: ["Mod-i"] },
  { id: "underline", group: "文字装飾", label: "下線", keys: ["Mod-u"] },
  { id: "emphasis", group: "文字装飾", label: "傍点", keys: ["Mod-Shift-e"] },
  { id: "ruby", group: "文字装飾", label: "ルビを編集", keys: ["Mod-Shift-r"] },
  { id: "strike", group: "文字装飾", label: "取り消し線", keys: [] },
  { id: "inline-code", group: "文字装飾", label: "インラインコード", keys: ["Mod-e"] },
  { id: "link", group: "文字装飾", label: "リンクを編集", keys: ["Mod-k"] },
  { id: "grow", group: "選択", label: "単語を選択・広げる", keys: ["Mod-d"] },
  { id: "grow-back", group: "選択", label: "単語の選択を縮める", keys: ["Mod-Shift-d"] },
  { id: "line", group: "選択", label: "行を選択・広げる", keys: ["Mod-l"] },
  { id: "line-back", group: "選択", label: "行の選択を縮める", keys: ["Mod-Shift-l"] },
  { id: "all-matches", group: "選択", label: "すべての一致を選択", keys: [] },
  { id: "settings", group: "ファイル・ウィンドウ", label: "設定を開く", keys: ["Mod-,"] },
  { id: "new-note", group: "ファイル・ウィンドウ", label: "新規メモ", keys: ["Mod-n"] },
  { id: "open-file", group: "ファイル・ウィンドウ", label: "ファイルを開く", keys: ["Mod-o"] },
  { id: "save-notes", group: "ファイル・ウィンドウ", label: "保存", keys: ["Mod-s"] },
  { id: "close-tab", group: "ファイル・ウィンドウ", label: "タブを閉じる", keys: ["Mod-w"] },
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map(n => ({
    id: `tab-${n}`, group: "ファイル・ウィンドウ", label: n === 0 ? "右端のタブを選択" : `${n}番目のタブを選択`, keys: [`Mod-${n}`],
  })),
  { id: "sidebar-left", group: "表示", label: "左サイドバーを開閉", keys: ["Mod-Shift-s"] },
  { id: "sidebar-right", group: "表示", label: "右サイドバーを開閉", keys: ["Mod-Shift-b"] },
  { id: "bottom-panel", group: "表示", label: "下パネルを開閉", keys: ["Mod-j"] },
  { id: "split-right", group: "表示", label: "エディタを右に分割", keys: ["Mod-\\"] },
  { id: "split-down", group: "表示", label: "エディタを下に分割", keys: ["Mod-Shift-\\"] },
  { id: "format-bar", group: "表示", label: "文字装飾バーを開閉", keys: [] },
  { id: "backdrop", group: "表示", label: "背景を切り替える", keys: ["Mod-Alt-b"] },
  { id: "backdrop-next", group: "表示", label: "次の背景に切り替える", keys: [] },
  { id: "backdrop-prev", group: "表示", label: "前の背景に切り替える", keys: [] },
];

export const groupNames = [...new Set(commands.map(command => command.group))];

// エディタの固定キー(切り取り・コピー・貼り付け・すべて選択・終了)。設定では変えられないので、割り当てを拒否する。
// Mod は macOS では ⌘、他では Ctrl として比べる。
export const reservedKeys = [
  "Mod-x", "Mod-c", "Mod-v", "Mod-a", "Mod-q",
];

const modifierNames: Record<string, string> = {
  alt: "alt", option: "alt", ctrl: "ctrl", control: "ctrl", meta: "meta", cmd: "meta", command: "meta",
  shift: "shift", mod: "mod",
};
const modifierOrder = ["ctrl", "alt", "shift", "meta"];

export const isMac = () => typeof navigator !== "undefined"
  ? /Mac|iPhone|iPad/.test(navigator.platform)
  : typeof process !== "undefined" && process.platform === "darwin";

// 修飾キーを固定順に並べた、比較用の文字列にする。
export function canonical(key: unknown, mac = isMac()) {
  const mods = new Set<string>();
  let rest = String(key);
  for (;;) {
    const match = /^([A-Za-z]+)-(?=.)/.exec(rest);
    const name = match && modifierNames[match[1]!.toLowerCase()];
    if (!name) break;
    mods.add(name === "mod" ? (mac ? "meta" : "ctrl") : name);
    rest = rest.slice(match[0].length);
  }
  const base = rest.toLowerCase();
  return [...modifierOrder.filter(name => mods.has(name)), base].join("-");
}

const codeNames: Record<string, string> = {
  BracketLeft: "[", BracketRight: "]", Comma: ",", Period: ".", Slash: "/", Semicolon: ";",
  Quote: "'", Minus: "-", Equal: "=", Backquote: "`", Backslash: "\\", Space: "Space",
};
const modifierKeys = new Set(["Shift", "Control", "Alt", "Meta", "AltGraph", "CapsLock", "Fn"]);

function baseKey(event: KeyLike) {
  if (/^Key[A-Z]$/.test(event.code)) return event.code.slice(3).toLowerCase();
  if (/^Digit\d$/.test(event.code)) return event.code.slice(5);
  return codeNames[event.code] ?? event.key;
}

// キーイベントを canonical 形式にする。修飾キーだけのときは null。
export function eventKey(event: KeyLike) {
  if (modifierKeys.has(event.key)) return null;
  const mods: string[] = [];
  if (event.ctrlKey) mods.push("Ctrl");
  if (event.altKey) mods.push("Alt");
  if (event.shiftKey) mods.push("Shift");
  if (event.metaKey) mods.push("Meta");
  return canonical([...mods, baseKey(event)].join("-"), false);
}

// 記録したキーを保存用の表記(Mod を使う形)にする。
export function recordedKey(event: KeyLike, mac = isMac()) {
  if (modifierKeys.has(event.key)) return null;
  const mods: string[] = [];
  if (mac ? event.ctrlKey : false) mods.push("Ctrl");
  if (event.altKey) mods.push("Alt");
  if (event.shiftKey) mods.push("Shift");
  if (mac ? event.metaKey : event.ctrlKey) mods.push("Mod");
  if (!mac && event.metaKey) mods.push("Meta");
  return [...mods, baseKey(event)].join("-");
}

// 文字入力と衝突する、修飾キーなしのキーは割り当てられない。
export function assignable(key: string) {
  const parts = canonical(key, false).split("-");
  const base = parts.at(-1)!;
  const mods = parts.length - 1;
  if (mods === 0) return /^(f\d+|escape)$/.test(base) ? base !== "escape" : false;
  if (mods === 1 && parts[0] === "shift") return base.length > 1 && !/^(space)$/.test(base);
  return true;
}

/** エディタの固定キーか。設定で割り当てても、固定の操作が先に動いてしまうので使えない。 */
export function reservedKey(key: string, mac = isMac()) {
  const name = canonical(key, mac);
  return reservedKeys.some(reserved => canonical(reserved, mac) === name);
}

/** 表示用に、修飾キーとキー本体を1つずつの文字列に分ける。 */
export function keyParts(key: string, mac = isMac()) {
  const parts = canonical(key, mac).split("-");
  const base = parts.pop()!;
  // macOS は記号、Windows / Linux は文字。矢印はどの環境でも表示できるので共通で記号にする。
  const names: Record<string, string> = mac
    ? { ctrl: "⌃", alt: "⌥", shift: "⇧", meta: "⌘" }
    : { ctrl: "Ctrl", alt: "Alt", shift: "Shift", meta: "Win" };
  const symbols: Record<string, string> = {
    arrowup: "↑", arrowdown: "↓", arrowleft: "←", arrowright: "→",
    ...(mac
      ? { enter: "⏎", tab: "⇥", backspace: "⌫", delete: "⌦", escape: "Esc", space: "Space" }
      : { enter: "Enter", tab: "Tab", backspace: "Backspace", delete: "Delete", escape: "Esc", space: "Space" }),
  };
  const label = symbols[base] ?? (base.length === 1 ? base.toUpperCase() : base[0]!.toUpperCase() + base.slice(1));
  return [...parts.map(name => names[name]!), label];
}

export function formatKey(key: string, mac = isMac()) {
  return keyParts(key, mac).join(mac ? "" : "+");
}

// 保存された上書きを読み取る。コマンドごとに、キーの配列(空配列は割り当てなし)。
export function readOverrides(raw: unknown, mac = isMac()): Overrides {
  const known = new Set(commands.map(command => command.id));
  const result: Overrides = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return result;
  for (const [id, keys] of Object.entries(raw as Record<string, unknown>)) {
    if (!known.has(id) || !Array.isArray(keys)) continue;
    const valid = (keys as unknown[]).filter((key): key is string => typeof key === "string" && !!key && assignable(key) && !reservedKey(key, mac));
    result[id] = [...new Set(valid)].slice(0, 4);
  }
  return result;
}

export function keysFor(id: string, overrides: Overrides) {
  return overrides[id] ?? commands.find(command => command.id === id)!.keys;
}

// ユーザーが割り当てたコマンドを、既定のままのコマンドより先に並べる(重複したときは、ユーザーの割り当てを残す)。
const byPriority = (overrides: Overrides) => [
  ...commands.filter(command => command.id in overrides),
  ...commands.filter(command => !(command.id in overrides)),
];

// canonical キー → コマンド ID の表。同じキーが重複したときは、ユーザーの割り当てを優先し、次に先に定義されたコマンドを優先する。
export function lookupTable(overrides: Overrides, mac = isMac()) {
  const table = new Map<string, string>();
  for (const command of byPriority(overrides)) {
    for (const key of keysFor(command.id, overrides)) {
      const name = canonical(key, mac);
      if (!table.has(name)) table.set(name, command.id);
    }
  }
  return table;
}

// key を id に割り当てたとき、すでにそのキーを使っている別のコマンド。
export function conflict(id: string, key: string, overrides: Overrides, mac = isMac()) {
  const name = canonical(key, mac);
  return commands.find(command => command.id !== id
    && keysFor(command.id, overrides).some(other => canonical(other, mac) === name));
}

// 初期値に戻したとき、すでに別のコマンドが使っているキーがあれば、そのコマンド。
export function resetConflict(id: string, overrides: Overrides, mac = isMac()) {
  const { [id]: _removed, ...rest } = overrides;
  const defaults = commands.find(command => command.id === id)!.keys;
  for (const key of defaults) {
    const other = conflict(id, key, rest, mac);
    if (other) return other;
  }
  return undefined;
}

// 保存データの中で、別のコマンドと重複しているキーを取り除く。先に定義されたコマンドを優先する。
export function dropDuplicates(overrides: Overrides, mac = isMac()): Overrides {
  const used = new Set<string>();
  const result: Overrides = {};
  for (const command of byPriority(overrides)) {
    const keys = keysFor(command.id, overrides).filter(key => {
      const name = canonical(key, mac);
      if (used.has(name)) return false;
      used.add(name);
      return true;
    });
    if (command.id in overrides || keys.length !== keysFor(command.id, overrides).length) result[command.id] = keys;
  }
  return result;
}

export function createBindings(storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> = globalThis.localStorage) {
  let overrides: Overrides = {};
  try { overrides = dropDuplicates(readOverrides(JSON.parse(storage.getItem(storageKey) ?? "null"))); } catch {}
  let table = lookupTable(overrides);
  const listeners = new Set<() => void>();
  const commit = (next: Overrides) => {
    overrides = next;
    table = lookupTable(overrides);
    if (Object.keys(overrides).length) storage.setItem(storageKey, JSON.stringify(overrides));
    else storage.removeItem(storageKey);
    for (const listener of listeners) listener();
  };
  return {
    keys: (id: string) => keysFor(id, overrides),
    customized: (id: string) => id in overrides,
    anyCustomized: () => Object.keys(overrides).length > 0,
    getOverrides: (): Overrides => ({ ...overrides }),
    // イベントに割り当てられたコマンド ID。なければ undefined。
    match: (event: KeyLike) => {
      const key = eventKey(event);
      return key ? table.get(key) : undefined;
    },
    conflict: (id: string, key: string) => conflict(id, key, overrides),
    resetConflict: (id: string) => resetConflict(id, overrides),
    set(id: string, keys: string[]) { commit({ ...overrides, [id]: keys }); },
    reset(id: string) {
      const { [id]: _removed, ...rest } = overrides;
      commit(rest);
    },
    resetAll() { commit({}); },
    replaceOverrides(next: Overrides) { commit(dropDuplicates(readOverrides(next))); },
    subscribe(listener: () => void) { listeners.add(listener); return () => listeners.delete(listener); },
  };
}

// CodeMirror 形式のキーを Electron のアクセラレータ表記にする。
export function acceleratorFor(key: string, mac = isMac()) {
  const parts = canonical(key, mac).split("-");
  const base = parts.pop()!;
  const names: Record<string, string> = { ctrl: "Ctrl", alt: "Alt", shift: "Shift", meta: mac ? "Cmd" : "Super" };
  const keys: Record<string, string> = { arrowup: "Up", arrowdown: "Down", arrowleft: "Left", arrowright: "Right", enter: "Return", tab: "Tab", space: "Space" };
  const label = keys[base] ?? (base.length === 1 ? base.toUpperCase() : base[0]!.toUpperCase() + base.slice(1));
  return [...parts.map(name => names[name]), label].join("+");
}
