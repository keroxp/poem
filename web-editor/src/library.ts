import type { EditorState } from "@codemirror/state";
import { $ } from "./dom.ts";
import { bodyIsEmpty, bodyPreview, decodeRows, encodeNote, fileBodyIsEmpty } from "./note-file.ts";
import type { NoteBody, NoteListResult, NoteSummary, PoemDesktop } from "./types.ts";
import type { Group, Workspace } from "./workspace.ts";
import { emptyDoc } from "./workspace.ts";

interface LibraryOptions {
  desktop: PoemDesktop & Required<Pick<PoemDesktop, "notes">>;
  workspace: Workspace;
  /** 一覧を読み込む前に表示している文書。一覧が空のときの最初のメモにする。 */
  seed: EditorState;
}
interface TrashEntry { id: string; token: string }
type NoteRecord = { title: string; preview?: string };
type NoteItem = NoteSummary & Partial<Pick<NoteBody, "content">>;

const seedId = "f3bf0ad0-360e-42a0-818a-1285687fc62e";
const lastNote = "poem-selected-note";
// 分割を入れる前のタブの保存先。ペインの並びが保存されていないときだけ読む。
const legacyTabsKey = "poem-open-tabs";
// 一覧に固定で並ぶ長文サンプルも、メモと同じようにタブで開く。
const sampleId = "long";

export function installLibrary({ desktop, workspace, seed }: LibraryOptions) {
  const list = $(".desktop-library");
  const status = $("#save-status");
  const renameDialog = $<HTMLDialogElement>("#rename-note");
  const renameInput = $<HTMLInputElement>("input", renameDialog);
  const notes = new Map<string, NoteItem>();
  const buttons = new Map<string, HTMLButtonElement>();
  const pending = new Map<string, EditorState>();
  const undoTrash: TrashEntry[] = [], redoTrash: TrashEntry[] = [];
  // ペインごとの、最後に要求した読み込み。遅れて届いた古い読み込みは捨てる。
  const requested = new WeakMap<Group, symbol>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let saving = Promise.resolve(true);
  let skipped = 0;

  const message = (text: string) => { if (status.textContent !== text) status.textContent = text; };
  const displayTitle = (note: NoteRecord) => note.title.trim() || note.preview || "無題のメモ";

  function report(error: unknown) {
    console.error(error);
    message("ファイルを操作できませんでした");
  }

  const currentDocument = () => workspace.activeGroup().doc;

  const exists = (id: string) => notes.has(id) || id === sampleId;
  const tabTitle = (id: string) => id === sampleId
    ? document.querySelector(`[data-sample="${sampleId}"] .desktop-note-title`)?.textContent ?? "長文サンプル"
    : displayTitle(notes.get(id)!);

  // タブを閉じたとき、本文が空のメモは、ゴミ箱へ移す(取り消しで戻せる)。
  // 開いている文書と未保存の内容は、いまの内容で調べ、それ以外は保存ファイルを読んで調べる。
  // どのペインのタブにも残っていないメモだけを調べる。
  async function discardIfEmpty(id: string) {
    if (!notes.has(id) || workspace.isOpen(id)) return;
    const state = workspace.model(id) ?? pending.get(id);
    const empty = state ? bodyIsEmpty(state.doc) : fileBodyIsEmpty(await desktop.notes("open", id));
    if (empty && !workspace.isOpen(id)) await trash(id);
  }

  function closeTab(id: string, group = workspace.activeGroup()) {
    workspace.closeTab(group, id);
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

  // 一覧では、操作中のペインで表示している文書を選択中にする。
  function updateSelection() {
    for (const [id, button] of buttons) {
      if (currentDocument() === id) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    }
  }

  function blank(group = workspace.activeGroup()) {
    requested.delete(group);
    workspace.show(group, emptyDoc);
  }

  // 文書を読み込んで、ペイン(指定がなければ操作中のペイン)に表示する。
  async function open(id: string, file?: NoteBody, focus = true, group = workspace.activeGroup()): Promise<boolean> {
    if (id === sampleId) {
      requested.delete(group);
      workspace.show(group, id);
      if (focus) group.view.focus();
      return true;
    }
    if (!notes.has(id)) return false;
    const ticket = Symbol();
    requested.set(group, ticket);
    const rows = workspace.hasModel(id) ? undefined : decodeRows(file ?? await desktop.notes("open", id));
    if (requested.get(group) !== ticket || !notes.has(id) || !workspace.contains(group)) return false;
    requested.delete(group);
    workspace.show(group, id, rows);
    if (focus) group.view.focus();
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
      if (workspace.composing()) scheduleSave();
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
      workspace.renderTabs();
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
    const group = workspace.activeGroup();
    if (await open(id, file, true, group)) {
      const { view } = group;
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
    const view = workspace.activeView();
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
  renameDialog.addEventListener("close", () => workspace.focus());

  let acting = false;
  async function archive(id: string) {
    if (workspace.composing()) return;
    const active = currentDocument() === id;
    // 保存とゴミ箱への移動が終わるまで、このメモを開いているペインでは入力させない。
    for (const view of workspace.viewsOf(id)) view.contentDOM.inert = true;
    try {
      if (!await flush() || pending.has(id)) return;
      const token = await desktop.notes("trash", id);
      notes.delete(id);
      pending.delete(id);
      render();
      // 開いていたペインでは隣のタブへ移る。タブがなくなったペインは閉じる(最後の1つは空にする)。
      const near = workspace.forget(id);
      if (active) {
        const group = workspace.activeGroup();
        if (!near && workspace.groups().length === 1 && group.doc === emptyDoc) {
          const next = notes.keys().next().value;
          if (next) await open(next, undefined, false, group);
        }
        const focusId = near ?? workspace.activeGroup().doc;
        (buttons.get(focusId) ?? document.querySelector<HTMLElement>("[data-new-note]"))?.focus();
      }
      return token;
    } finally {
      workspace.refreshInert();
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

  workspace.enableTabs({
    title: tabTitle,
    exists,
    open: (group, id, focus) => { open(id, undefined, focus, group).catch(report); },
    closed: id => { discardIfEmpty(id).catch(report); },
    newNote: () => command("new-note"),
  });
  workspace.onActive(updateSelection);
  workspace.activeView().contentDOM.inert = true;
  desktop.notes("list", encodeNote(seed, seedId)).then(async (result: NoteListResult) => {
    skipped = result.skipped;
    for (const item of result.notes) notes.set(item.id, item);
    render();
    const saved = localStorage.getItem(lastNote) ?? localStorage.getItem("narrative-selected-note");
    const restored = workspace.restore(exists);
    if (restored) {
      // ペインごとに、前回表示していた文書を開く。
      for (const { group, doc } of restored) {
        if (doc) await open(doc, undefined, false, group);
        else blank(group);
      }
      if (restored.every(({ doc }) => !doc)) {
        const first = saved && notes.has(saved) ? saved : notes.keys().next().value;
        if (first) await open(first, undefined, false);
      }
    } else {
      try {
        const legacy = JSON.parse(localStorage.getItem(legacyTabsKey) ?? "null");
        workspace.setTabs(workspace.activeGroup(), (legacy?.tabs ?? []).filter(exists));
      } catch {}
      const first = saved && notes.has(saved) ? saved : notes.keys().next().value;
      if (first) await open(first, undefined, false);
      else blank();
    }
    workspace.refreshInert();
    if (skipped) message(`${skipped}件のファイルを開けませんでした`);
  }).catch((error: unknown) => {
    workspace.refreshInert();
    report(error);
  });

  return {
    command, changed, updateSelection,
    openSample: () => open(sampleId).catch(report),
    openTitle(title: string) {
      const candidate = [...notes.values()].find(item => displayTitle(item) === title);
      if (!candidate) return false;
      open(candidate.id).catch(report);
      return true;
    },
    history(action: string) {
      const restoring = action === "undo";
      const source = restoring ? undoTrash : redoTrash;
      if (workspace.hasFocus() || !source.length || acting) return false;
      moveHistory(source, restoring ? redoTrash : undoTrash, restoring).catch(report);
      return true;
    },
  };
}
