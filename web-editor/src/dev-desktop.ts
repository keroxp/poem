import { devMenuHooks, devMenuStore, type DevMenuRow } from "./store/dev-menu.ts";
import { root } from "./poetic-root.ts";
import { DevMenu } from "./stanza/DevMenu.tsx";
// Electronなしのブラウザ確認用に、preloadが公開する window.poemDesktop を代替する。
// 開発サーバー(import.meta.env.DEV)だけで読み込まれ、本番ビルドには含まれない。
// メモはlocalStorageに保存する。URLに ?desktop=off を付けるとWeb単体の表示になる。
import type { BackdropMenuContext, HeadingMenuContext, NoteFile, NoteListEntry, NoteMenuContext, PoemDesktop } from "./types.ts";
import { devWallpaper } from "./dev-wallpaper.ts";
import { parseHead } from "./note-format.ts";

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
  const headOf = (text: string) => {
    const first = text.indexOf("\n");
    if (first < 0) throw new Error("Missing line break");
    const eol = first > 0 && text[first - 1] === "\r" ? "\r\n" : "\n";
    if (!text.endsWith(eol)) throw new Error("The last line must end with a line break");
    const lines: string[] = [];
    let start = 0;
    let closed = false;
    while (start < text.length) {
      const next = text.indexOf(eol, start);
      const line = next < 0 ? text.slice(start) : text.slice(start, next);
      if (eol === "\n" ? line.includes("\r") : /[\r\n]/.test(line)) throw new Error("Mixed or stray line break");
      lines.push(line);
      if (closed) break;
      if (line === "-->") closed = true;
      if (next < 0) break;
      start = next + eol.length;
    }
    return parseHead(lines);
  };
  const titleOf = (text: string) => { try { return headOf(text).title; } catch { return ""; } };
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
      const { title } = headOf(text);
      const item = store.notes[id];
      if (!item) throw new Error("Note not found");
      const modified = Date.now();
      store.notes[id] = { ...item, text, modified };
      persist();
      return { id, title, modified, group: item.group ?? "" };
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
    ] : [["新規グループ", "new-group"], ["開く…", "open-file"], ["Finderで表示", "reveal-library"]];
    popupMenu(rootItems, item => emit(item[1], id ?? context.group, item[2]), moveItems);
  }

  function showBackdropMenu(context: BackdropMenuContext = { items: [], active: null, slideshow: false }) {
    const items = context.items ?? [];
    const rootItems: MenuItem[] = [];
    if (items.length >= 2) {
      rootItems.push(["次の背景", "view:backdrop-next"], ["前の背景", "view:backdrop-prev"], null);
    }
    const subItems: MenuItem[] = [];
    if (items.length >= 1) {
      rootItems.push(["壁紙を選択", "drill"]);
      subItems.push(["戻る", "back"], null, ...items.map((item): MenuItem => [
        item.id === context.active ? `✓ ${item.label}` : item.label,
        "view:backdrop-select",
        item.id,
      ]));
    }
    if (items.length >= 2) {
      rootItems.push([context.slideshow ? "✓ スライドショー" : "スライドショー", "view:backdrop-slideshow"]);
    }
    if (rootItems.length) rootItems.push(null);
    rootItems.push(["背景の設定…", "settings", "window"]);
    popupMenu(rootItems, item => {
      if (item[1] === "view:backdrop-select") emit(item[1], item[2]);
      else emit(item[1], undefined, item[2]);
    }, subItems);
  }

  // できない操作は出さない(ネイティブでは灰色)。
  function showHeadingMenu(index: number, context: HeadingMenuContext) {
    const items: MenuItem[] = context.rename ? [["名前を変更…", "heading:rename"]] : [];
    const moves: MenuItem[] = [];
    if (context.up) moves.push(["上へ移動", "heading:up"]);
    if (context.down) moves.push(["下へ移動", "heading:down"]);
    const levels: MenuItem[] = [];
    if (context.promote) levels.push(["見出しを上げる", "heading:promote"]);
    if (context.demote) levels.push(["見出しを下げる", "heading:demote"]);
    for (const group of [moves, levels]) if (group.length) items.push(...(items.length ? [null] : []), ...group);
    popupMenu(items, item => emit(item[1], String(index)));
  }

  function showWallpaperItemMenu(id: string, context: { active?: boolean } = {}) {
    const items: MenuItem[] = context.active
      ? [["削除", "wallpaper:remove"]]
      : [["この壁紙を表示", "wallpaper:select"], null, ["削除", "wallpaper:remove"]];
    popupMenu(items, item => emit(item[1], id));
  }

  // ネイティブのコンテキストメニューの代替。表示は DevMenu スタンザ。
  function popupMenu(rootItems: MenuItem[], pick: (item: [string, string, string?]) => void, subItems: MenuItem[] = []) {
    let level = rootItems;
    const rowsOf = (items: MenuItem[]): DevMenuRow[] => items.map((item, index) => item
      ? { key: String(index), label: item[0], kind: item[1] === "back" ? "back" : item[1] === "drill" ? "drill" : "item" }
      : { key: String(index), label: "", kind: "rule" });
    devMenuHooks.pick = key => {
      const item = level[Number(key)];
      if (!item) return;
      if (item[1] === "drill") devMenuStore.actions.rows(rowsOf(level = subItems));
      else if (item[1] === "back") devMenuStore.actions.rows(rowsOf(level = rootItems));
      else { devMenuStore.actions.hide(); pick(item); }
    };
    devMenuStore.actions.show({ rows: rowsOf(rootItems), left: lastPointer.x, top: lastPointer.y });
  }

  const lastPointer = { x: 0, y: 0 };
  addEventListener("contextmenu", event => { lastPointer.x = event.clientX; lastPointer.y = event.clientY; }, true);

  // アプリメニューの代替。ブラウザが予約するキーは奪わない範囲で、エディタ外でのみ動かす。
  addEventListener("keydown", event => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.defaultPrevented) return;
    const inSidebar = event.composedPath().some(node => node instanceof Element && node.classList.contains("desktop-sidebar"));
    const key = event.key.toLowerCase();
    const command = ({ ",": "settings", s: "save-notes", n: "new-note", o: "open-file" } as Record<string, string>)[key]
      ?? (inSidebar && key === "z" ? (event.shiftKey ? "redo" : "undo") : undefined);
    if (!command || (event.shiftKey && command !== "redo")) return;
    event.preventDefault();
    emit(command);
  });

  // ブラウザ確認用の外部ファイルモック。
  const sampleMarkdown = [
    "---",
    "title: 一時編集サンプル",
    "draft: true",
    "---",
    "",
    "# Markdown 一時編集のサンプル",
    "",
    "Poem のテーマと文字組みのまま、生の `.md` ファイルを**一時タブ**で編集できます。",
    "*斜体*、~~取り消し線~~、`インラインコード`、[リンク](https://example.com)、[相対リンク](../docs/guide.md) に対応します。",
    "",
    "## リストと引用",
    "",
    "- サイドバーのライブラリには追加されません",
    "- Frontmatter やテーブルも変換ロスなしで保持します",
    "  - [ ] タスクリストもそのまま編集可能",
    "",
    "> 思いついたことを書き留め、必要なところだけ手早く整えて保存できます。",
    "",
    "### コードブロック",
    "",
    "```ts",
    "const greeting = (name: string) => `Hello, ${name}!`;",
    "```",
    "",
    "| 項目 | 状態 |",
    "| --- | --- |",
    "| Frontmatter | 保持 |",
    "| テーブル | 保持 |",
    "",
  ].join("\n");
  const extFiles = new Map<string, { id: string; name: string; path: string; text: string }>();
  const openEntryListeners: ((entry: { id: string; name: string; path: string; text: string }) => void)[] = [];
  const openTextMock = (name: string, text: string) => {
    const id = `external:${crypto.randomUUID()}`;
    const entry = { id, name, path: `/mock/${name}`, text };
    extFiles.set(id, entry);
    return entry;
  };
  const externalFiles: Record<string, (...args: any[]) => unknown> = {
    pick() {
      return new Promise(resolve => {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = ".poem,.md,.markdown,text/markdown";
        input.multiple = true;
        input.onchange = async () => {
          const files = Array.from(input.files ?? []);
          if (!files.length) { resolve(null); return; }
          const opened = [];
          for (const file of files) opened.push(openTextMock(file.name, await file.text()));
          resolve(opened);
        };
        input.oncancel = () => resolve(null);
        input.click();
      });
    },
    openText: (name: string, text: string) => openTextMock(name, text),
    save(id: string, text: string) {
      const entry = extFiles.get(id);
      if (!entry) throw new Error("Unknown external file");
      entry.text = text;
      console.info(`[dev-desktop] externalFiles.save: ${entry.path} (${text.length} chars)`);
      return { saved: true, name: entry.name, path: entry.path };
    },
    saveAs(id: string, text: string) {
      const entry = extFiles.get(id);
      if (!entry) return { canceled: true };
      entry.text = text;
      console.info(`[dev-desktop] externalFiles.saveAs: ${entry.path}`);
      return { saved: true, name: entry.name, path: entry.path };
    },
    reveal(id: string) {
      const entry = extFiles.get(id);
      console.info(`[dev-desktop] reveal external: ${entry?.path ?? id}`);
    },
    close(id: string) { extFiles.delete(id); return true; },
    pauseClose() {},
  };

  const desktop: PoemDesktop = {
    // ?update で配布版のボタンを試す。ダウンロードも再起動も行わない。
    onUpdateStatus(listener) {
      if (!params.has("update")) return;
      const version = "0.3.0";
      listener({ phase: "available", version });
      desktop.updateAction = phase => {
        if (phase === "available") {
          listener({ phase: "downloading", version });
          setTimeout(() => listener({ phase: "ready", version }), 1500);
        } else if (phase === "ready") listener({ phase: "idle", version: "" });
      };
    },
    wallpaper: devWallpaper,
    cli: (() => {
      let installed = false;
      const make = () => ({
        available: true,
        installed,
        state: installed ? "installed" as const : "not-installed" as const,
        targetPath: "/usr/local/bin/poem",
        sourcePath: "/Applications/Poem.app/Contents/Resources/bin/poem",
        currentTarget: installed ? "/Applications/Poem.app/Contents/Resources/bin/poem" : null,
      });
      return async (command: "status" | "install" | "uninstall") => {
        if (command === "install") installed = true;
        else if (command === "uninstall") installed = false;
        return make();
      };
    })(),
    platform: /Mac/.test(navigator.platform) ? "darwin" : /Win/.test(navigator.platform) ? "win32" : "linux",
    setOutlineShortcuts() {},
    setViewMenu() {},
    setAppearance(source: string, background?: string) { console.debug("[dev-desktop] setAppearance", source, background); },
    notes: async (command: string, ...args: unknown[]) => notes[command]!(...args),
    externalFiles: async (command: string, ...args: unknown[]) => externalFiles[command]!(...args),
    openDroppedFile: async (file: File) => openTextMock(file.name, await file.text()),
    onOpenExternalEntry: listener => { openEntryListeners.push(listener); },
    showNoteMenu,
    showBackdropMenu,
    showHeadingMenu,
    showWallpaperItemMenu,
    onEditCommand: listener => { editListeners.push(listener); },
    onFlushNotes(listener) { addEventListener("pagehide", () => listener()); },
  };
  window.poemDesktop = desktop;
  root.mount(DevMenu, document.body);
  document.title = `${document.title} (dev)`;
  if (params.has("md")) {
    setTimeout(() => {
      const entry = openTextMock("sample.md", sampleMarkdown);
      openEntryListeners.forEach(listener => listener(entry));
    }, 50);
  }
  console.info("[dev-desktop] OS連携をモックして起動しました。無効化: ?desktop=off / 一時MDサンプル: ?md");
}
