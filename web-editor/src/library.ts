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
interface TrashEntry { id: string; token: string; group: string }
type NoteRecord = { title: string; preview?: string };
type NoteItem = NoteSummary & Partial<Pick<NoteBody, "content">>;

const seedId = "f3bf0ad0-360e-42a0-818a-1285687fc62e";
const lastNote = "poem-selected-note";
const tabsKey = "poem-open-tabs";
const collapsedKey = "poem-collapsed-groups";
// 一覧のアイコンは、フォルダ・ファイル・見出しのボタンとも同じ寸法と線で描く。
const fileIcon = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>';
const dragType = "application/x-poem-note";
// 一覧に固定で並ぶ長文サンプルも、メモと同じようにタブで開く。
const sampleId = "long";

export function installLibrary({ desktop, view, selectDocument, hasDocument, currentDocument }: LibraryOptions) {
  const list = $(".desktop-library");
  const status = $("#save-status");
  const renameDialog = $<HTMLDialogElement>("#rename-note");
  const renameInput = $<HTMLInputElement>("input", renameDialog);
  const groupDialog = $<HTMLDialogElement>("#group-name");
  const groupInput = $<HTMLInputElement>("input", groupDialog);
  const groupTitle = $("#group-name-title", groupDialog);
  const tabBar = $(".desktop-tabs");
  const notes = new Map<string, NoteItem>();
  const buttons = new Map<string, HTMLButtonElement>();
  const groupItems = new Map<string, { row: HTMLButtonElement; items: HTMLElement }>();
  const groups: string[] = [];
  const collapsed = new Set<string>();
  const pending = new Map<string, EditorState>();
  const undoTrash: TrashEntry[] = [], redoTrash: TrashEntry[] = [];
  const trashed = new Map<string, string>();
  const takeGroup = (token: string) => { const group = trashed.get(token) ?? ""; trashed.delete(token); return group; };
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

  function noteRow(record: NoteItem) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "list-row";
    button.draggable = true;
    const icon = document.createElement("span");
    icon.className = "desktop-note-icon list-row-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.innerHTML = fileIcon;
    const title = document.createElement("span");
    title.className = "desktop-note-title list-row-label";
    title.textContent = displayTitle(record);
    button.append(icon, title);
    button.addEventListener("click", () => { open(record.id).catch(report); });
    button.addEventListener("contextmenu", event => {
      event.preventDefault();
      event.stopPropagation();
      button.focus();
      desktop.showNoteMenu(record.id, { group: record.group, groups });
    });
    button.addEventListener("keydown", event => {
      if (event.key !== "Delete" && event.key !== "Backspace") return;
      event.preventDefault();
      trash(record.id).catch(report);
    });
    button.addEventListener("dragstart", event => {
      event.dataTransfer?.setData(dragType, record.id);
      if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
    });
    button.dataset.noteId = record.id;
    buttons.set(record.id, button);
    return button;
  }

  function setCollapsed(name: string, value: boolean) {
    if (value) collapsed.add(name); else collapsed.delete(name);
    try { localStorage.setItem(collapsedKey, JSON.stringify([...collapsed])); } catch {}
    const entry = groupItems.get(name);
    if (!entry) return;
    entry.items.hidden = value;
    entry.row.setAttribute("aria-expanded", String(!value));
  }

  function groupRow(name: string) {
    const wrapper = document.createElement("div");
    wrapper.className = "desktop-group";
    wrapper.dataset.group = name;
    const row = document.createElement("button");
    row.type = "button";
    row.className = "list-row desktop-group-row";
    row.dataset.groupRow = name;
    const chevron = document.createElement("span");
    chevron.className = "desktop-group-icon list-row-icon";
    chevron.setAttribute("aria-hidden", "true");
    // 閉じたフォルダと開いたフォルダ。どちらを見せるかは aria-expanded で切り替える。
    const svg = (body: string, cls: string) => `<svg class="${cls}" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
    chevron.innerHTML = svg('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>', "folder-closed") +
      svg('<path d="M3 17V6a1 1 0 0 1 1-1h5l2 2h7a1 1 0 0 1 1 1v2"/><path d="M3.5 19h14.2a1 1 0 0 0 1-.7l2.2-7a1 1 0 0 0-1-1.3H6.2a1 1 0 0 0-1 .7z"/>', "folder-open");
    const label = document.createElement("span");
    label.className = "list-row-label";
    label.textContent = name;
    const members = [...notes.values()].filter(item => item.group === name);
    const count = document.createElement("span");
    count.className = "list-row-meta";
    count.textContent = String(members.length);
    row.append(chevron, label, count);
    const items = document.createElement("div");
    items.className = "desktop-group-items list-view";
    items.append(...members.map(noteRow));
    wrapper.append(row, items);
    groupItems.set(name, { row, items });
    row.addEventListener("click", () => setCollapsed(name, !collapsed.has(name)));
    row.addEventListener("contextmenu", event => {
      event.preventDefault();
      event.stopPropagation();
      row.focus();
      desktop.showNoteMenu(undefined, { group: name });
    });
    row.addEventListener("keydown", event => {
      if (event.key !== "Delete" && event.key !== "Backspace") return;
      event.preventDefault();
      deleteGroup(name).catch(report);
    });
    setCollapsed(name, collapsed.has(name));
    return wrapper;
  }

  function render() {
    // 作り直しで行が置き換わっても、フォーカスは同じ行に戻す。
    const active = document.activeElement as HTMLElement | null;
    const focused = active && list.contains(active) ? { note: active.dataset.noteId, group: active.dataset.groupRow } : undefined;
    list.replaceChildren();
    buttons.clear();
    groupItems.clear();
    for (const name of groups) list.append(groupRow(name));
    for (const record of notes.values()) if (!record.group) list.append(noteRow(record));
    updateSelection();
    if (focused?.note) buttons.get(focused.note)?.focus();
    else if (focused?.group) groupItems.get(focused.group)?.row.focus();
  }

  // ドロップ先のグループ。グループの行・中身の上ならそのグループ、それ以外の余白やグループ外のメモの上は最上位。
  const dropGroup = (event: DragEvent) => (event.target as Element).closest<HTMLElement>("[data-group]")?.dataset.group ?? "";
  let dropMark: Element | undefined;
  function markDrop(element: Element | undefined) {
    if (dropMark === element) return;
    dropMark?.removeAttribute("data-drop-target");
    dropMark = element;
    dropMark?.setAttribute("data-drop-target", "");
  }
  list.addEventListener("dragover", event => {
    if (!event.dataTransfer?.types.includes(dragType)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    markDrop((event.target as Element).closest("[data-group]") ?? list);
  });
  list.addEventListener("dragleave", event => {
    // 子要素の間を移るときは relatedTarget が空になることがあるので、枠は drop / dragend で消す。
    if (event.relatedTarget && !list.contains(event.relatedTarget as Node)) markDrop(undefined);
  });
  list.addEventListener("drop", event => {
    const id = event.dataTransfer?.getData(dragType);
    markDrop(undefined);
    if (!id) return;
    event.preventDefault();
    move(id, dropGroup(event)).catch(report);
  });
  list.addEventListener("dragend", () => markDrop(undefined));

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
    const group = notes.get(id)!.group;
    if (group && collapsed.has(group)) setCollapsed(group, false);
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

  async function create(group = "") {
    const file = await desktop.notes("create", group || undefined);
    const id = file.id.toLowerCase();
    file.group = group;
    const previous = [...notes];
    notes.clear();
    notes.set(id, file);
    for (const [key, item] of previous) notes.set(key, item);
    if (group) setCollapsed(group, false);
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

  // グループ名を入力するダイアログ。キャンセルされたら undefined。
  function askGroupName(title: string, initial = ""): Promise<string | undefined> {
    return new Promise(resolve => {
      let result: string | undefined;
      groupTitle.textContent = title;
      groupInput.value = initial;
      const confirm = $("[data-group-confirm]", groupDialog);
      const accept = () => { result = groupInput.value.trim(); groupDialog.close(); };
      const key = (event: KeyboardEvent) => {
        if (event.key === "Enter" && !event.isComposing) { event.preventDefault(); accept(); }
      };
      confirm.addEventListener("click", accept);
      groupInput.addEventListener("keydown", key);
      groupDialog.addEventListener("close", () => {
        confirm.removeEventListener("click", accept);
        groupInput.removeEventListener("keydown", key);
        resolve(result || undefined);
      }, { once: true });
      groupDialog.showModal();
      groupInput.select();
    });
  }
  $("[data-group-cancel]", groupDialog).addEventListener("click", () => groupDialog.close());

  const invalidGroupName = (name: string) =>
    /[/\\:]/.test(name) || name.startsWith(".") || /\.(poem|narrative)$/.test(name) ? "グループ名に / \\ : 、先頭の . 、拡張子 .poem は使えません"
      : new TextEncoder().encode(name).length > 255 ? "グループ名が長すぎます" : "";
  const hasGroup = (name: string, except?: string) =>
    groups.some(group => group !== except && group.toLowerCase() === name.toLowerCase());

  async function newGroup(): Promise<string | undefined> {
    const name = await askGroupName("新規グループ");
    if (!name) return;
    const problem = invalidGroupName(name) || (hasGroup(name) ? "同じ名前のグループがあります" : "");
    if (problem) { message(problem); return; }
    const created: string = await desktop.notes("createGroup", name);
    groups.push(created);
    groups.sort((a, b) => a.localeCompare(b, "ja"));
    render();
    return created;
  }

  async function renameGroup(name: string) {
    if (!groups.includes(name)) return;
    const entered = await askGroupName("グループ名を変更", name);
    if (!entered || entered === name) return;
    const problem = invalidGroupName(entered) || (hasGroup(entered, name) ? "同じ名前のグループがあります" : "");
    if (problem) { message(problem); return; }
    if (!groups.includes(name)) return;
    const next: string = await desktop.notes("renameGroup", name, entered);
    groups[groups.indexOf(name)] = next;
    groups.sort((a, b) => a.localeCompare(b, "ja"));
    for (const item of notes.values()) if (item.group === name) item.group = next;
    for (const entry of [...undoTrash, ...redoTrash]) if (entry.group === name) entry.group = next;
    if (collapsed.delete(name)) collapsed.add(next);
    render();
  }

  async function deleteGroup(name: string) {
    if (!groups.includes(name)) return;
    if ([...notes.values()].some(item => item.group === name)) {
      message("メモが入っているグループは削除できません");
      return;
    }
    await desktop.notes("deleteGroup", name);
    groups.splice(groups.indexOf(name), 1);
    collapsed.delete(name);
    render();
  }

  async function move(id: string, group: string) {
    const item = notes.get(id);
    if (!item || item.group === group || acting) return;
    if (group && !groups.includes(group)) return;
    await desktop.notes("move", id, group || undefined);
    item.group = group;
    if (group) setCollapsed(group, false);
    render();
  }

  async function moveToNewGroup(id: string) {
    const name = await newGroup();
    if (name) await move(id, name);
  }

  let acting = false;
  async function archive(id: string) {
    if (view.compositionStarted) return;
    const active = currentDocument() === id;
    if (active) view.contentDOM.inert = true;
    try {
      if (!await flush() || pending.has(id)) return;
      const token = await desktop.notes("trash", id);
      trashed.set(token, notes.get(id)?.group ?? "");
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
      undoTrash.push({ id, token, group: takeGroup(token) });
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
        const item = await desktop.notes("restore", entry.id, entry.token, entry.group || undefined);
        notes.set(entry.id, item);
        if (item.group && !groups.includes(item.group)) { groups.push(item.group); groups.sort((a, b) => a.localeCompare(b, "ja")); }
        render();
        await open(entry.id, item, false);
        buttons.get(entry.id)!.focus();
      } else {
        const token = await archive(entry.id);
        if (!token) return;
        entry.token = token;
        entry.group = takeGroup(token);
      }
      source.pop();
      destination.push(entry);
    } finally {
      acting = false;
    }
  }

  const actions: Record<string, (id: string, arg?: string) => unknown> = {
    // 開いているメモがグループの中なら、同じグループに作る。
    "new-note": () => create(notes.get(currentDocument())?.group ?? ""),
    "new-note-in-group": (name: string) => create(name),
    "new-group": newGroup,
    "rename-group": renameGroup,
    "delete-group": deleteGroup,
    "move-note": (id: string, group?: string) => move(id, group ?? ""),
    "move-note-new-group": moveToNewGroup,
    "save-notes": flush,
    "reveal-library": () => desktop.notes("reveal"),
    "reveal-note": (id: string) => desktop.notes("reveal", notes.has(id) ? id : undefined),
    "close-tab": async () => closeTab(currentDocument()),
    "rename-note": rename,
    "trash-note": trash,
  };
  function command(action: string, id = currentDocument(), arg?: string) {
    if (!Object.hasOwn(actions, action)) return false;
    if (!document.querySelector("dialog[open]")) Promise.resolve(actions[action]!(id, arg)).catch(report);
    return true;
  }

  $("[data-new-note]").addEventListener("click", () => command("new-note"));
  $("[data-new-note-list]").addEventListener("click", () => command("new-note"));
  $("[data-new-group]").addEventListener("click", () => command("new-group"));
  // 一覧の余白を右クリックしたときは、保存先(文書フォルダ)のメニューを出す。
$(".desktop-sidebar").addEventListener("contextmenu", event => {
    if ((event.target as Element).closest("button, input, dialog")) return;
    event.preventDefault();
    desktop.showNoteMenu(undefined, { groups });
  });
  desktop.onFlushNotes(async () => {
    while (pending.size) if (!await flush()) return false;
    return true;
  });

  view.contentDOM.inert = true;
  desktop.notes("list", encodeNote(view.state, seedId)).then(async (result: NoteListResult) => {
    skipped = result.skipped;
    for (const item of result.notes) notes.set(item.id, item);
    groups.push(...result.groups);
    try { for (const name of JSON.parse(localStorage.getItem(collapsedKey) ?? "[]")) collapsed.add(name); } catch {}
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
