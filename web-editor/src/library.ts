import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { $ } from "./dom.ts";
import { bodyIsEmpty, bodyPreview, decodeRows, encodeNote, fileBodyIsEmpty } from "./note-file.ts";
import type { Row } from "./note.ts";
import type { NoteBody, NoteListResult, NoteSummary, PoemDesktop } from "./types.ts";

interface LibraryOptions {
  desktop: PoemDesktop & Required<Pick<PoemDesktop, "notes">>;
  view: EditorView;
  selectDocument(id: string, rows?: Row[]): void;
  hasDocument(id: string): boolean;
  currentDocument(): string;
}
interface TrashEntry { id: string; token: string }
type NoteRecord = { title: string; preview?: string };
type NoteItem = NoteSummary & Partial<Pick<NoteBody, "content">>;

const seedId = "f3bf0ad0-360e-42a0-818a-1285687fc62e";
const lastNote = "poem-selected-note";
const tabsKey = "poem-open-tabs";
// 一覧に固定で並ぶ長文サンプルも、メモと同じようにタブで開く。
const sampleId = "long";

export function installLibrary({ desktop, view, selectDocument, hasDocument, currentDocument }: LibraryOptions) {
  const list = $(".desktop-library");
  const status = $("#save-status");
  const renameDialog = $<HTMLDialogElement>("#rename-note");
  const renameInput = $<HTMLInputElement>("input", renameDialog);
  const tabBar = $(".desktop-tabs");
  const notes = new Map<string, NoteItem>();
  const buttons = new Map<string, HTMLButtonElement>();
  const pending = new Map<string, EditorState>();
  const undoTrash: TrashEntry[] = [], redoTrash: TrashEntry[] = [];
  let requested: symbol | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let saving = Promise.resolve(true);
  let skipped = 0;
  let tabIds: string[] = [];

  const message = (text: string) => { if (status.textContent !== text) status.textContent = text; };
  const displayTitle = (note: NoteRecord) => note.title.trim() || note.preview || "無題のメモ";

  function report(error: unknown) {
    console.error(error);
    message("ファイルを操作できませんでした");
  }

  function saveTabs() {
    localStorage.setItem(tabsKey, JSON.stringify({ tabs: tabIds }));
  }

  const exists = (id: string) => notes.has(id) || id === sampleId;
  const tabTitle = (id: string) => id === sampleId
    ? document.querySelector(`[data-sample="${sampleId}"] .desktop-note-title`)?.textContent ?? "長文サンプル"
    : displayTitle(notes.get(id)!);

  function renderTabs() {
    tabBar.hidden = !tabIds.length;
    tabBar.replaceChildren(...tabIds.filter(exists).map(id => {
      const tab = document.createElement("div");
      tab.className = "desktop-tab";
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-selected", String(currentDocument() === id));
      const title = document.createElement("button");
      title.type = "button";
      title.className = "desktop-tab-title";
      title.textContent = tabTitle(id);
      title.addEventListener("click", () => { open(id).catch(report); });
      const close = document.createElement("button");
      close.type = "button";
      close.className = "desktop-tab-close bar-button";
      close.title = "タブを閉じる";
      close.setAttribute("aria-label", "タブを閉じる");
      // 「+」ボタンのアイコンと同じ図形(CSSで45度回して×にする)。
      close.innerHTML = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14"/><path d="M5 12h14"/></svg>';
      close.addEventListener("click", () => closeTab(id));
      tab.addEventListener("auxclick", event => { if (event.button === 1) closeTab(id); });
      tab.append(title, close);
      return tab;
    }));
  }

  // 文書を開いたときにタブへ登録する。
  function track(id: string) {
    if (!tabIds.includes(id)) tabIds.push(id);
    saveTabs();
    renderTabs();
  }

  function neighbour(id: string) {
    const at = tabIds.indexOf(id);
    const rest = tabIds.filter(tab => tab !== id && exists(tab));
    return rest[Math.min(Math.max(at, 0), rest.length - 1)];
  }

  function dropTab(id: string) {
    tabIds = tabIds.filter(tab => tab !== id);
    saveTabs();
  }

  // タブを閉じたとき、本文が空のメモは、ゴミ箱へ移す(取り消しで戻せる)。
  // 開いている文書と未保存の内容は、いまの内容で調べ、それ以外は保存ファイルを読んで調べる。
  async function discardIfEmpty(id: string, state: EditorState | undefined) {
    if (!notes.has(id)) return;
    const empty = state ? bodyIsEmpty(state.doc) : fileBodyIsEmpty(await desktop.notes("open", id));
    if (empty) await trash(id);
  }

  function closeTab(id: string) {
    if (!tabIds.includes(id)) return;
    const state = currentDocument() === id ? view.state : pending.get(id);
    const next = currentDocument() === id ? neighbour(id) : undefined;
    dropTab(id);
    if (currentDocument() === id) {
      if (next) open(next, undefined, false).catch(report);
      else blank();
    }
    renderTabs();
    discardIfEmpty(id, state).catch(report);
  }

  function render() {
    list.replaceChildren();
    buttons.clear();
    for (const record of notes.values()) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "list-row";
      const icon = document.createElement("span");
      icon.className = "desktop-note-icon list-row-icon";
      icon.setAttribute("aria-hidden", "true");
      const title = document.createElement("span");
      title.className = "desktop-note-title list-row-label";
      title.textContent = displayTitle(record);
      button.append(icon, title);
      button.addEventListener("click", () => { open(record.id).catch(report); });
      button.addEventListener("contextmenu", event => {
        event.preventDefault();
        button.focus();
        desktop.showNoteMenu(record.id);
      });
      button.addEventListener("keydown", event => {
        if (event.key !== "Delete" && event.key !== "Backspace") return;
        event.preventDefault();
        trash(record.id).catch(report);
      });
      buttons.set(record.id, button);
      list.append(button);
    }
    updateSelection();
  }

  function updateSelection() {
    for (const [id, button] of buttons) {
      if (currentDocument() === id) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    }
    renderTabs();
  }

  function blank() {
    selectDocument("empty", [{ text: "" }, { text: "" }]);
    view.contentDOM.inert = true;
  }

  async function open(id: string, file?: NoteBody, focus = true): Promise<boolean> {
    if (id === sampleId) {
      requested = undefined;
      selectDocument(id);
      track(id);
      view.contentDOM.inert = false;
      if (focus) view.focus();
      return true;
    }
    if (!notes.has(id)) return false;
    const ticket = Symbol();
    requested = ticket;
    const rows = hasDocument(id) ? undefined : decodeRows(file ?? await desktop.notes("open", id));
    if (requested !== ticket || !notes.has(id)) return false;
    selectDocument(id, rows);
    track(id);
    view.contentDOM.inert = false;
    if (focus) view.focus();
    localStorage.setItem(lastNote, id);
    return true;
  }

  function flush() {
    clearTimeout(timer);
    saving = saving.then(async () => {
      let success = true;
      for (const [id, state] of [...pending]) {
        if (!notes.has(id)) continue;
        try {
          await desktop.notes("save", encodeNote(state, id));
          if (pending.get(id) === state) pending.delete(id);
        } catch (error) {
          console.error(error);
          success = false;
        }
      }
      if (!success) message("保存できませんでした。⌘S で再試行");
      else if (!pending.size) message(skipped ? `${skipped}件のファイルを開けませんでした` : "保存済み");
      return success;
    });
    return saving;
  }

  function scheduleSave() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (view.compositionStarted) scheduleSave();
      else flush();
    }, 700);
  }

  function changed(id: string, state: EditorState) {
    const item = notes.get(id);
    if (!item) return;
    const title = state.doc.line(1).text;
    const preview = title.trim() ? "" : bodyPreview(state.doc);
    if (item.title !== title || item.preview !== preview) {
      item.title = title;
      item.preview = preview;
      buttons.get(id)!.querySelector(".desktop-note-title")!.textContent = displayTitle(item);
      renderTabs();
    }
    pending.set(id, state);
    message("保存待ち");
    scheduleSave();
  }

  async function create() {
    const file = await desktop.notes("create");
    const id = file.id.toLowerCase();
    const previous = [...notes];
    notes.clear();
    notes.set(id, file);
    for (const [key, item] of previous) notes.set(key, item);
    render();
    // タイトルは入力させず、すぐ本文から書き始められるようにする。
    if (await open(id, file)) {
      view.dispatch({ selection: { anchor: view.state.doc.line(Math.min(2, view.state.doc.lines)).from }, scrollIntoView: true });
    }
  }

  async function rename(id: string) {
    if (!await open(id, undefined, false)) return;
    renameInput.value = notes.get(id)!.title;
    renameDialog.showModal();
    renameInput.select();
  }

  $("[data-rename-confirm]", renameDialog).addEventListener("click", () => {
    if (!notes.has(currentDocument())) return;
    const first = view.state.doc.line(1);
    view.dispatch({ changes: { from: first.from, to: first.to, insert: renameInput.value } });
    renameDialog.close();
    view.focus();
    flush();
  });
  renameDialog.addEventListener("keydown", event => {
    if (event.key === "Enter" && event.target === renameInput && !event.isComposing) {
      event.preventDefault();
      $("[data-rename-confirm]", renameDialog).click();
    }
  });
  $("[data-rename-cancel]", renameDialog).addEventListener("click", () => renameDialog.close());
  renameDialog.addEventListener("close", () => view.focus());

  let acting = false;
  async function archive(id: string) {
    if (view.compositionStarted) return;
    const active = currentDocument() === id;
    if (active) view.contentDOM.inert = true;
    try {
      if (!await flush() || pending.has(id)) return;
      const token = await desktop.notes("trash", id);
      const near = neighbour(id);
      notes.delete(id);
      pending.delete(id);
      dropTab(id);
      render();
      if (active && currentDocument() === id) {
        const next = near ?? notes.keys().next().value;
        if (next) await open(next, undefined, false);
        else blank();
        (buttons.get(next) ?? $("[data-new-note]")).focus();
      }
      return token;
    } finally {
      if (currentDocument() !== "empty") view.contentDOM.inert = false;
    }
  }

  async function trash(id: string) {
    if (!notes.has(id) || acting) return;
    acting = true;
    try {
      const token = await archive(id);
      if (!token) return;
      undoTrash.push({ id, token });
      redoTrash.length = 0;
    } finally {
      acting = false;
    }
  }

  async function moveHistory(source: TrashEntry[], destination: TrashEntry[], restoring: boolean) {
    acting = true;
    try {
      const entry = source.at(-1)!;
      if (restoring) {
        const item = await desktop.notes("restore", entry.id, entry.token);
        notes.set(entry.id, item);
        render();
        await open(entry.id, item, false);
        buttons.get(entry.id)!.focus();
      } else {
        const token = await archive(entry.id);
        if (!token) return;
        entry.token = token;
      }
      source.pop();
      destination.push(entry);
    } finally {
      acting = false;
    }
  }

  const actions: Record<string, (id: string) => unknown> = {
    "new-note": create,
    "save-notes": flush,
    "reveal-library": () => desktop.notes("reveal"),
    "reveal-note": (id: string) => desktop.notes("reveal", notes.has(id) ? id : undefined),
    "close-tab": async () => closeTab(currentDocument()),
    "rename-note": rename,
    "trash-note": trash,
  };
  function command(action: string, id = currentDocument()) {
    if (!Object.hasOwn(actions, action)) return false;
    if (!document.querySelector("dialog[open]")) Promise.resolve(actions[action]!(id)).catch(report);
    return true;
  }

  $("[data-new-note]").addEventListener("click", () => command("new-note"));
  // 一覧の余白を右クリックしたときは、保存先(文書フォルダ)のメニューを出す。
$(".desktop-sidebar").addEventListener("contextmenu", event => {
    if ((event.target as Element).closest("button, input, dialog")) return;
    event.preventDefault();
    desktop.showNoteMenu();
  });
  desktop.onFlushNotes(async () => {
    while (pending.size) if (!await flush()) return false;
    return true;
  });

  view.contentDOM.inert = true;
  desktop.notes("list", encodeNote(view.state, seedId)).then(async (result: NoteListResult) => {
    skipped = result.skipped;
    for (const item of result.notes) notes.set(item.id, item);
    try {
      const saved = JSON.parse(localStorage.getItem(tabsKey) ?? "null");
      tabIds = (saved?.tabs ?? []).filter(exists);
    } catch {}
    render();
    const saved = localStorage.getItem(lastNote) ?? localStorage.getItem("narrative-selected-note");
    const first = saved && notes.has(saved) ? saved : notes.keys().next().value;
    if (first) await open(first, undefined, false);
    else blank();
    if (skipped) message(`${skipped}件のファイルを開けませんでした`);
  }).catch((error: unknown) => {
    view.contentDOM.inert = false;
    report(error);
  });

  return {
    command, changed, updateSelection,
    openSample: () => open(sampleId).catch(report),
    invalidateSelection() { requested = undefined; },
    openTitle(title: string) {
      const candidate = [...notes.values()].find(item => displayTitle(item) === title);
      if (!candidate) return false;
      open(candidate.id).catch(report);
      return true;
    },
    history(action: string) {
      const restoring = action === "undo";
      const source = restoring ? undoTrash : redoTrash;
      if (view.hasFocus || !source.length || acting) return false;
      moveHistory(source, restoring ? redoTrash : undoTrash, restoring).catch(report);
      return true;
    },
  };
}
