import { iconNode } from "./icons.ts";
// Electronなしのブラウザ確認用に、preloadが公開する window.poemDesktop を代替する。
// 開発サーバー(import.meta.env.DEV)だけで読み込まれ、本番ビルドには含まれない。
// メモはlocalStorageに保存する。URLに ?desktop=off を付けるとWeb単体の表示になる。
import type { NoteFile, NoteListEntry, NoteMenuContext, PoemDesktop } from "./types.ts";
import { devWallpaper } from "./dev-wallpaper.ts";
import { parseNote } from "./note-format.ts";

// text はファイルの中身(NOTE_FORMAT.md)。ブラウザ確認ではヘッダーと改行コードはそのまま保存する。
interface StoredNote { id: string; text: string; modified: number; group?: string }
interface Store { notes: Record<string, StoredNote>; trash: Record<string, StoredNote>; groups?: string[] }

// 旧形式(JSON)のころの保存先は読まない。
const storeKey = "poem-dev-desktop-v1";
// 新しいメモは文章モードで、空の段落から書き始める。
const newNote = "<!-- poem 1\nmode: prose\n-->\n# 無題のメモ\n\n";

export function installDevDesktop() {
  const params = new URLSearchParams(location.search);
  if (window.poemDesktop || params.get("desktop") === "off") return;

  const load = (): Store => {
    try { return JSON.parse(localStorage.getItem(storeKey) ?? "null") ?? { notes: {}, trash: {} }; }
    catch { return { notes: {}, trash: {} }; }
  };
  const store = load();
  const persist = () => localStorage.setItem(storeKey, JSON.stringify(store));
  const titleOf = (text: string) => { try { return parseNote(text).title; } catch { return ""; } };
  const entry = ({ id, text, modified, group }: StoredNote): NoteListEntry => {
    const title = titleOf(text);
    return { id, title, modified, group: group ?? "", ...(title.trim() ? {} : { text }) };
  };
  const file = (item: StoredNote): NoteFile => ({ ...entry(item), text: item.text });

  const editListeners: ((command: string, id?: string, arg?: string) => void)[] = [];
  const emit = (command: string, id?: string, arg?: string) => editListeners.forEach(listener => listener(command, id, arg));

  const notes: Record<string, (...args: any[]) => unknown> = {
    list(seeds?: string[]) {
      if (!Object.keys(store.notes).length) {
        if (!seeds) return { notes: [], groups: [], skipped: 0, empty: true };
        const now = Date.now();
        seeds.forEach((text, index) => {
          const id = crypto.randomUUID();
          store.notes[id] = { id, text, modified: now + index };
        });
        persist();
      }
      const list = Object.values(store.notes).sort((a, b) => b.modified - a.modified);
      const groups = [...new Set([...(store.groups ?? []), ...list.map(item => item.group ?? "").filter(Boolean)])]
        .sort((a, b) => a.localeCompare(b, "ja"));
      return { notes: list.map(entry), groups, skipped: 0 };
    },
    open(id: string) {
      const item = store.notes[id];
      if (!item) throw Object.assign(new Error("Note not found"), { code: "ENOENT" });
      return file(item);
    },
    create(group?: string) {
      const item: StoredNote = { id: crypto.randomUUID(), text: newNote, modified: Date.now(), group: group ?? "" };
      store.notes[item.id] = item;
      persist();
      return file(item);
    },
    save(id: string, text: string) {
      parseNote(text);
      const item = store.notes[id];
      if (!item) throw new Error("Note not found");
      store.notes[id] = { ...item, text, modified: Date.now() };
      persist();
      const { text: _, ...summary } = entry(store.notes[id]!);
      return summary;
    },
    trash(id: string) {
      const token = crypto.randomUUID();
      store.trash[token] = store.notes[id]!;
      delete store.notes[id];
      persist();
      return token;
    },
    createGroup(name: string) {
      if (!name || /[/\\:]/.test(name) || name.startsWith(".")) throw new Error("Invalid group name");
      if ((store.groups ?? []).includes(name)) throw Object.assign(new Error("Group already exists"), { code: "EEXIST" });
      store.groups = [...new Set([...(store.groups ?? []), name])];
      persist();
      return name;
    },
    renameGroup(name: string, next: string) {
      if (!next || /[/\\:]/.test(next) || next.startsWith(".")) throw new Error("Invalid group name");
      if (next !== name && (store.groups ?? []).includes(next)) throw Object.assign(new Error("Group already exists"), { code: "EEXIST" });
      store.groups = (store.groups ?? []).map(group => group === name ? next : group);
      for (const item of Object.values(store.notes)) if (item.group === name) item.group = next;
      persist();
      return next;
    },
    deleteGroup(name: string) {
      if (Object.values(store.notes).some(item => item.group === name)) throw new Error("Group is not empty");
      store.groups = (store.groups ?? []).filter(group => group !== name);
      persist();
    },
    move(id: string, group?: string) {
      if (!store.notes[id]) throw Object.assign(new Error("Note not found"), { code: "ENOENT" });
      store.notes[id]!.group = group ?? "";
      persist();
    },
    restore(id: string, token: string, group?: string) {
      const item = store.trash[token];
      if (!item || item.id !== id) throw new Error("Trash entry does not match note");
      if (store.notes[id]) throw Object.assign(new Error("Note already exists"), { code: "EEXIST" });
      const known = new Set([...(store.groups ?? []), ...Object.values(store.notes).map(note => note.group ?? "")]);
      item.group = group && known.has(group) ? group : "";
      store.notes[id] = item;
      delete store.trash[token];
      persist();
      return file(item);
    },
    reveal: () => console.info("[dev-desktop] reveal: ブラウザ確認ではFinderを開きません"),
  };

  type MenuItem = [string, string, string?] | null;

  function showNoteMenu(id?: string, context: NoteMenuContext = {}) {
    const groups = context.groups ?? [];
    const targets = ["", ...groups].filter(group => group !== (context.group ?? ""));
    // 「グループへ移動」は、押すとグループの一覧に入る(ドリルダウン)。
    const moveItems: MenuItem[] = [
      ["戻る", "back"], null,
      ...targets.map((group): MenuItem => [group || "(グループなし)", "move-note", group]),
      ...(targets.length ? [null] : []),
      ["新規グループ", "move-note-new-group"],
    ];
    const rootItems: MenuItem[] = id !== undefined ? [
      ["名前を変更…", "rename-note"],
      ["グループへ移動", "drill"],
      ["Finderで表示", "reveal-note"], null, ["ゴミ箱に入れる", "trash-note"],
    ] : context.group !== undefined ? [
      ["新規メモ", "new-note-in-group"], ["名前を変更…", "rename-group"], null, ["グループを削除…", "delete-group"],
    ] : [["新規グループ", "new-group"], ["Finderで表示", "reveal-library"]];
    popupMenu(rootItems, item => emit(item[1], id ?? context.group, item[2]), moveItems);
  }

  function showBackdropMenu() {
    popupMenu([["背景の設定…", "settings", "window"]], item => emit(item[1], undefined, item[2]));
  }

  // ネイティブのコンテキストメニューの代替。
  function popupMenu(rootItems: MenuItem[], pick: (item: [string, string, string?]) => void, subItems: MenuItem[] = []) {
    document.querySelector(".dev-note-menu")?.remove();
    const menu = document.createElement("div");
    menu.className = "dev-note-menu";
    menu.setAttribute("role", "menu");
    Object.assign(menu.style, {
      position: "fixed", zIndex: 1000, left: `${lastPointer.x}px`, top: `${lastPointer.y}px`,
      minWidth: "180px", padding: "4px", background: "Canvas", color: "CanvasText",
      border: "1px solid GrayText", borderRadius: "var(--theme-control-radius)", boxShadow: "0 6px 20px #0004", font: "13px system-ui",
    });
    const fill = (items: MenuItem[]) => {
      menu.replaceChildren();
      for (const item of items) {
        if (!item) {
          const rule = document.createElement("hr");
          rule.style.margin = "4px 0";
          menu.append(rule);
          continue;
        }
        const button = document.createElement("button");
        button.type = "button";
        button.setAttribute("role", "menuitem");
        button.textContent = item[0];
        if (item[1] === "back") button.prepend(iconNode("chevronLeft"));
        if (item[1] === "drill") button.append(iconNode("chevronRight"));
        Object.assign(button.style, { display: "flex", alignItems: "center", justifyContent: item[1] === "drill" ? "space-between" : "flex-start", gap: "4px", width: "100%", padding: "6px 10px", textAlign: "left",
          border: 0, background: "transparent", color: "inherit", font: "inherit", cursor: "default" });
        button.addEventListener("click", () => {
          if (item[1] === "drill") fill(subItems);
          else if (item[1] === "back") fill(rootItems);
          else { menu.remove(); pick(item); }
        });
        menu.append(button);
      }
    };
    fill(rootItems);
    document.body.append(menu);
    // 画面下端・右端のボタンでもはみ出さないよう、ネイティブメニューと同じく内側に寄せる。
    const box = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(0, Math.min(lastPointer.x, innerWidth - box.width))}px`;
    menu.style.top = `${Math.max(0, lastPointer.y + box.height > innerHeight ? lastPointer.y - box.height : lastPointer.y)}px`;
    const close = (event: Event) => {
      if (event.type === "keydown" && (event as KeyboardEvent).key !== "Escape") return;
      if (event.type === "pointerdown" && menu.contains(event.target as Node)) return;
      menu.remove();
      removeEventListener("pointerdown", close, true);
      removeEventListener("keydown", close, true);
    };
    addEventListener("pointerdown", close, true);
    addEventListener("keydown", close, true);
  }

  const lastPointer = { x: 0, y: 0 };
  addEventListener("contextmenu", event => { lastPointer.x = event.clientX; lastPointer.y = event.clientY; }, true);

  // アプリメニューの代替。ブラウザが予約するキーは奪わない範囲で、エディタ外でのみ動かす。
  addEventListener("keydown", event => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.defaultPrevented) return;
    const inSidebar = (event.target as Element).closest?.(".desktop-sidebar");
    const command = ({ ",": "settings", s: "save-notes", n: "new-note" } as Record<string, string>)[event.key.toLowerCase()]
      ?? (inSidebar && event.key.toLowerCase() === "z" ? (event.shiftKey ? "redo" : "undo") : undefined);
    if (!command || (event.shiftKey && command !== "redo")) return;
    event.preventDefault();
    emit(command);
  });

  const desktop: PoemDesktop = {
    wallpaper: devWallpaper,
    platform: /Mac/.test(navigator.platform) ? "darwin" : /Win/.test(navigator.platform) ? "win32" : "linux",
    setOutlineShortcuts() {},
    setViewMenu() {},
    setAppearance(source: string, background?: string) { console.debug("[dev-desktop] setAppearance", source, background); },
    notes: async (command: string, ...args: unknown[]) => notes[command]!(...args),
    showNoteMenu,
    showBackdropMenu,
    onEditCommand: listener => { editListeners.push(listener); },
    onFlushNotes(listener) { addEventListener("pagehide", () => listener()); },
  };
  window.poemDesktop = desktop;
  document.title = `${document.title} (dev)`;
  console.info("[dev-desktop] OS連携をモックして起動しました。無効化: ?desktop=off");
}
