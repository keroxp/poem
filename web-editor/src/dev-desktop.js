// Electronなしのブラウザ確認用に、preloadが公開する window.poemDesktop を代替する。
// 開発サーバー(import.meta.env.DEV)だけで読み込まれ、本番ビルドには含まれない。
// メモはlocalStorageに保存する。URLに ?desktop=off を付けるとWeb単体の表示になる。
const storeKey = "poem-dev-desktop";
const referenceEpoch = Date.UTC(2001, 0, 1);

export function installDevDesktop() {
  const params = new URLSearchParams(location.search);
  if (window.poemDesktop || params.get("desktop") === "off") return;

  const load = () => {
    try {
      const saved = localStorage.getItem(storeKey) ?? localStorage.getItem("narrative-dev-desktop");
      return JSON.parse(saved) ?? { notes: {}, trash: {} };
    }
    catch { return { notes: {}, trash: {} }; }
  };
  const store = load();
  const persist = () => localStorage.setItem(storeKey, JSON.stringify(store));
  const preview = roots => {
    for (const node of roots) {
      const text = (node.runs ?? []).map(run => run.text).join("").trim() || preview(node.children ?? []);
      if (text) return text.slice(0, 60);
    }
    return "";
  };
  const summary = ({ id, title, modified, content }) => ({ id, title, modified, preview: title.trim() ? "" : preview(content?.roots ?? []) });

  const editListeners = [];
  const emit = (command, id) => editListeners.forEach(listener => listener(command, id));

  const notes = {
    list(seed) {
      if (!Object.keys(store.notes).length) {
        store.notes[seed.note.id.toLowerCase()] = { ...seed.note, id: seed.note.id.toLowerCase() };
        persist();
      }
      const list = Object.values(store.notes).sort((a, b) => b.modified - a.modified);
      return { notes: list.map(summary), skipped: 0 };
    },
    open: id => structuredClone(store.notes[id]),
    create() {
      const item = {
        id: crypto.randomUUID(), title: "無題のメモ", content: { roots: [{ runs: [], children: [] }] },
        modified: (Date.now() - referenceEpoch) / 1000,
      };
      store.notes[item.id] = item;
      persist();
      return structuredClone(item);
    },
    save({ note }) {
      const id = note.id.toLowerCase();
      if (!store.notes[id]) throw new Error("Note not found");
      store.notes[id] = { ...note, id };
      persist();
      return summary(store.notes[id]);
    },
    trash(id) {
      const token = crypto.randomUUID();
      store.trash[token] = store.notes[id];
      delete store.notes[id];
      persist();
      return token;
    },
    restore(id, token) {
      const item = store.trash[token];
      if (!item || item.id !== id) throw new Error("Trash entry does not match note");
      store.notes[id] = item;
      delete store.trash[token];
      persist();
      return structuredClone(item);
    },
    reveal: () => console.info("[dev-desktop] reveal: ブラウザ確認ではFinderを開きません"),
  };

  function showNoteMenu(id) {
    document.querySelector(".dev-note-menu")?.remove();
    const menu = document.createElement("div");
    menu.className = "dev-note-menu";
    menu.setAttribute("role", "menu");
    Object.assign(menu.style, {
      position: "fixed", zIndex: 1000, left: `${lastPointer.x}px`, top: `${lastPointer.y}px`,
      minWidth: "180px", padding: "4px", background: "Canvas", color: "CanvasText",
      border: "1px solid GrayText", borderRadius: "6px", boxShadow: "0 6px 20px #0004", font: "13px system-ui",
    });
    const items = [
      ["名前を変更…", "rename-note"], ["Finderで表示", "reveal-note"], null, ["ゴミ箱に入れる", "trash-note"],
    ];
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
      Object.assign(button.style, { display: "block", width: "100%", padding: "6px 10px", textAlign: "left",
        border: 0, background: "transparent", color: "inherit", font: "inherit", cursor: "default" });
      button.addEventListener("click", () => { menu.remove(); emit(item[1], id); });
      menu.append(button);
    }
    document.body.append(menu);
    const close = event => {
      if (event.type === "keydown" && event.key !== "Escape") return;
      if (event.type === "pointerdown" && menu.contains(event.target)) return;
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
    const inSidebar = event.target.closest?.(".desktop-sidebar");
    const command = { ",": "settings", s: "save-notes", n: "new-note" }[event.key.toLowerCase()]
      ?? (inSidebar && event.key.toLowerCase() === "z" ? (event.shiftKey ? "redo" : "undo") : undefined);
    if (!command || (event.shiftKey && command !== "redo")) return;
    event.preventDefault();
    emit(command);
  });

  window.poemDesktop = {
    platform: /Mac/.test(navigator.platform) ? "darwin" : /Win/.test(navigator.platform) ? "win32" : "linux",
    setOutlineShortcuts() {},
    setViewMenu() {},
    setAppearance(source, background) { console.debug("[dev-desktop] setAppearance", source, background); },
    notes: async (command, ...args) => notes[command](...args),
    showNoteMenu,
    onEditCommand: listener => editListeners.push(listener),
    onFlushNotes(listener) { addEventListener("pagehide", () => listener()); },
  };
  document.title = `${document.title} (dev)`;
  console.info("[dev-desktop] OS連携をモックして起動しました。無効化: ?desktop=off");
}
