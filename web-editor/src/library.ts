import type { EditorState } from "@codemirror/state";
import { confirmDialog } from "./confirm-dialog.ts";
import { $ } from "./dom.ts";
import { iconNode } from "./icons.ts";
import { bodyPreview, decodeNoteFile, encodeNote, noteIsEmpty, textNoteIsEmpty, textPreview } from "./note-file.ts";
import { NoteFormatError } from "./note-format.ts";
import type { NoteFile, NoteListResult, NoteSummary, PoemDesktop } from "./types.ts";
import type { Group, NoteContent, Workspace } from "./workspace.ts";
import { statusStore } from "./store/status.ts";
import { emptyDoc } from "./workspace.ts";

interface LibraryOptions {
  desktop: PoemDesktop & Required<Pick<PoemDesktop, "notes">>;
  workspace: Workspace;
  /** 保存先が空のときに最初に作るメモの内容(保存ファイルの文字列)。空のときだけ呼ばれる。 */
  seeds: () => Promise<string[]> | string[];
}
interface TrashEntry { id: string; token: string; group: string }
type NoteRecord = { title: string; preview?: string };
type NoteItem = NoteSummary;
// ファイルの中身を除いた、一覧に持つ要約。
const summaryOf = ({ text: _text, ...item }: NoteFile): NoteItem => item;
const lastNote = "poem-selected-note";
const collapsedKey = "poem-collapsed-groups";
// 一覧のアイコンは、フォルダ・ファイル・見出しのボタンとも同じ寸法と線で描く。
const fileIcon = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>';
const dragType = "application/x-poem-note";

export function installLibrary({ desktop, workspace, seeds }: LibraryOptions) {
  const list = $(".desktop-library");
  const savedNotes = new Set<string>();
  const notes = new Map<string, NoteItem>();
  const buttons = new Map<string, HTMLButtonElement>();
  const groupItems = new Map<string, { row: HTMLButtonElement; add: HTMLButtonElement; items: HTMLElement }>();
  const groups: string[] = [];
  const collapsed = new Set<string>();
  const pending = new Map<string, EditorState>();
  const undoTrash: TrashEntry[] = [], redoTrash: TrashEntry[] = [];
  // ペインごとの、最後に要求した読み込み。遅れて届いた古い読み込みは捨てる。
  const requested = new WeakMap<Group, symbol>();
  const trashed = new Map<string, string>();
  const takeGroup = (token: string) => { const group = trashed.get(token) ?? ""; trashed.delete(token); return group; };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let saving = Promise.resolve(true);
  let skipped = 0;

  // 操作エラー・競合は文書を切り替えても残す。通常の保存表示は操作中の文書に限る。
  let notice = "";
  function message(text: string) {
    notice = text;
    updateSaveStatus();
  }
  function updateSaveStatus() {
    const id = currentDocument();
    const text = pending.has(id) ? "保存待ち" : savedNotes.has(id) ? "保存済み" : "";
    statusStore.actions.sync({ message: notice || text });
  }
  const displayTitle = (note: NoteRecord) => note.title.trim() || note.preview || "無題のメモ";

  function report(error: unknown) {
    console.error(error);
    message("ファイルを操作できませんでした");
  }

  const currentDocument = () => workspace.activeGroup().doc;

  const exists = (id: string) => notes.has(id);
  const tabTitle = (id: string) => displayTitle(notes.get(id)!);

  // タブを閉じたとき、タイトルも本文も空のメモは、ゴミ箱へ移す(取り消しで戻せる)。
  // 開いている文書と未保存の内容は、いまの内容で調べ、それ以外は保存ファイルを読んで調べる。
  // どのペインのタブにも残っていないメモだけを調べる。
  async function discardIfEmpty(id: string) {
    if (!notes.has(id) || workspace.isOpen(id)) return;
    const state = workspace.model(id) ?? pending.get(id);
    const empty = state ? noteIsEmpty(state.doc) : textNoteIsEmpty((await desktop.notes("open", id) as NoteFile).text);
    if (empty && !workspace.isOpen(id)) await trash(id);
  }

  function closeTab(id: string, group = workspace.activeGroup()) {
    workspace.closeTab(group, id);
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
    // 1回クリックでプレビュー(次の選択で差し替わる)、ダブルクリックで固定タブにする。
    button.addEventListener("click", event => { open(record.id, undefined, true, workspace.activeGroup(), event.detail < 2 ? "preview" : "pin").catch(report); });
    button.addEventListener("contextmenu", event => {
      event.preventDefault();
      event.stopPropagation();
      button.focus();
      desktop.showNoteMenu(record.id, { group: record.group, groups });
    });
    button.addEventListener("keydown", event => {
      if (event.target !== button) return;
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

  // 最後に選んだフォルダ。ここで新規メモを作ると空のフォルダにも入る。メモを開くと解除する。
  let selectedGroup: string | undefined;
  const selectGroup = (name: string | undefined) => { selectedGroup = name; };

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
    const svg = (body: string, cls: string) => `<svg class="${cls}" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
    chevron.innerHTML = svg('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>', "folder-closed") +
      svg('<path d="M3 17V6a1 1 0 0 1 1-1h5l2 2h7a1 1 0 0 1 1 1v2"/><path d="M3.5 19h14.2a1 1 0 0 0 1-.7l2.2-7a1 1 0 0 0-1-1.3H6.2a1 1 0 0 0-1 .7z"/>', "folder-open");
    const label = document.createElement("span");
    label.className = "list-row-label";
    label.textContent = name;
    const members = [...notes.values()].filter(item => item.group === name);
    row.append(chevron, label);
    const items = document.createElement("div");
    items.className = "desktop-group-items list-view";
    items.append(...members.map(noteRow));
    // 新規メモのボタン。行(button)の中には置けないので、行と並べて重ねる。ホバー中だけ見える。
    const add = document.createElement("button");
    add.type = "button";
    // 見た目とアイコンは、一覧の見出しにある新規メモのボタンと同じにする。
    add.className = "panel-header-button bar-button desktop-group-add";
    add.title = add.ariaLabel = `「${name}」に新規メモ`;
    add.dataset.groupAdd = name;
    add.append(iconNode("plus"));
    add.addEventListener("click", () => { selectGroup(name); setCollapsed(name, false); command("new-note-in-group", name); });
    const head = document.createElement("div");
    head.className = "desktop-group-head";
    head.append(row, add);
    wrapper.append(head, items);
    groupItems.set(name, { row, add, items });
    row.addEventListener("click", () => { selectGroup(name); setCollapsed(name, !collapsed.has(name)); });
    row.addEventListener("focus", () => selectGroup(name));
    // 行の右端に重なる追加ボタンの上でも、行と同じメニューを出す。
    const groupMenu = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      row.focus();
      desktop.showNoteMenu(undefined, { group: name });
    };
    row.addEventListener("contextmenu", groupMenu);
    add.addEventListener("contextmenu", groupMenu);
    row.addEventListener("keydown", event => {
      if (event.target !== row) return;
      if (event.key !== "Delete" && event.key !== "Backspace") return;
      event.preventDefault();
      deleteGroup(name).catch(report);
    });
    setCollapsed(name, collapsed.has(name));
    return wrapper;
  }

  function render() {
    activeEdit?.finish(true, false);
    // 作り直しで行が置き換わっても、フォーカスは同じ行に戻す。
    const active = document.activeElement as HTMLElement | null;
    const focused = active && list.contains(active) ? { note: active.dataset.noteId, group: active.dataset.groupRow, add: active.dataset.groupAdd } : undefined;
    list.replaceChildren();
    buttons.clear();
    groupItems.clear();
    for (const name of groups) list.append(groupRow(name));
    for (const record of notes.values()) if (!record.group) list.append(noteRow(record));
    updateSelection();
    if (focused?.note) buttons.get(focused.note)?.focus();
    else if (focused?.group) groupItems.get(focused.group)?.row.focus();
    else if (focused?.add) groupItems.get(focused.add)?.add.focus();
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
  async function open(id: string, file?: NoteFile, focus = true, group = workspace.activeGroup(), mode?: "preview" | "pin"): Promise<boolean> {
    if (!notes.has(id)) return false;
    const ticket = Symbol();
    requested.set(group, ticket);
    let content: NoteContent | undefined;
    if (!workspace.hasModel(id)) {
      const text = (file ?? await desktop.notes("open", id) as NoteFile).text;
      try { content = decodeNoteFile(text); }
      catch (error) {
        if (!(error instanceof NoteFormatError)) throw error;
        // どのメモが、ファイルのどこで読めないかを示す。
        console.error(error);
        if (requested.get(group) === ticket) requested.delete(group);
        const note = notes.get(id);
        message(`「${note ? displayTitle(note) : "メモ"}」を開けませんでした。ファイルの${error.line}行目の形式が正しくありません`);
        return false;
      }
    }
    if (requested.get(group) !== ticket || !notes.has(id) || !workspace.contains(group)) return false;
    requested.delete(group);
    workspace.show(group, id, content, mode);
    selectGroup(undefined);
    const folder = notes.get(id)!.group;
    if (folder && collapsed.has(folder)) setCollapsed(folder, false);
    if (focus) group.view.focus();
    localStorage.setItem(lastNote, id);
    return true;
  }

  function flush() {
    clearTimeout(timer);
    saving = saving.then(async () => {
      let success = true;
      let conflictTitle: string | undefined;
      for (const [id, state] of [...pending]) {
        if (!notes.has(id)) continue;
        try {
          const saved = await desktop.notes("save", id, encodeNote(state)) as { conflict?: boolean } | undefined;
          // 外部で書き換えられていたファイルは上書きせず、別のファイルに保存している。
          if (saved?.conflict) conflictTitle ??= displayTitle(notes.get(id)!);
          if (pending.get(id) === state) {
            pending.delete(id);
            savedNotes.add(id);
            // 後続の文書の保存が終わる前に、操作中の文書の結果を反映する。
            if (!saved?.conflict && id === currentDocument()) updateSaveStatus();
          }
        } catch (error) {
          console.error(error);
          success = false;
        }
      }
      // 共通通知は後続の保存中に入力があっても消えないよう、全件の結果が揃ってから出す。
      if (!success) message("保存できませんでした。⌘S で再試行");
      else if (conflictTitle) message(`「${conflictTitle}」は外部で変更されていたため、別のファイル(競合)に保存しました`);
      else if (!pending.size) message(skipped ? `${skipped}件のファイルを開けませんでした` : "");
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
    message("");
    scheduleSave();
  }

  async function create(group = "") {
    const file: NoteFile = await desktop.notes("create", group || undefined);
    const id = file.id.toLowerCase();
    file.group = group;
    const previous = [...notes];
    notes.clear();
    notes.set(id, summaryOf(file));
    for (const [key, item] of previous) notes.set(key, item);
    if (group) setCollapsed(group, false);
    render();
    // タイトルは入力させず、すぐ本文から書き始められるようにする。
    const pane = workspace.activeGroup();
    if (await open(id, file, true, pane)) {
      const { view } = pane;
      view.dispatch({ selection: { anchor: view.state.doc.line(Math.min(2, view.state.doc.lines)).from } });
    }
  }

  // 行の名前をその場で入力に切り替える。Enter か フォーカス移動で確定、Esc で取り消す。
  // 確定のあとに行が作り直されても、キーで確定したときは同じ行へフォーカスを戻す。
  let activeEdit: { finish(accept: boolean, byKey: boolean): void } | undefined;
  function editInline(label: Element, initial: string, commit: (value: string) => Promise<unknown>, refocus: () => HTMLElement | undefined) {
    const row = label.closest<HTMLButtonElement>("button");
    if (!row || label.parentElement !== row) return;
    // 別の行を編集中なら、まずそちらを確定する。
    activeEdit?.finish(true, false);
    const input = document.createElement("input");
    input.type = "text";
    input.className = "list-row-input";
    input.value = initial;
    input.setAttribute("aria-label", "名前");
    const draggable = row.draggable;
    row.draggable = false;
    label.replaceWith(input);
    let done = false;
    const finish = (accept: boolean, byKey: boolean) => {
      if (done) return;
      done = true;
      if (activeEdit === handle) activeEdit = undefined;
      const value = input.value;
      row.draggable = draggable;
      if (input.isConnected) input.replaceWith(label);
      const back = () => { if (byKey) refocus()?.focus(); };
      if (!accept || value === initial) { back(); return; }
      commit(value).catch(report).finally(back);
    };
    const handle = { finish };
    activeEdit = handle;
    // 親のボタンは、スペースの keyup でクリックされる。入力中のスペースで行を開閉しない。
    input.addEventListener("keyup", event => {
      event.stopPropagation();
      if (event.key === " ") event.preventDefault();
    });
    input.addEventListener("keydown", event => {
      event.stopPropagation();
      if (event.isComposing) return;
      if (event.key === "Enter") { event.preventDefault(); finish(true, true); }
      else if (event.key === "Escape") { event.preventDefault(); finish(false, true); }
    });
    input.addEventListener("click", event => event.stopPropagation());
    input.addEventListener("blur", () => finish(true, false));
    input.focus();
    input.select();
  }

  function rename(id: string) {
    const item = notes.get(id);
    const button = buttons.get(id);
    if (!item || !button) return;
    if (item.group && collapsed.has(item.group)) setCollapsed(item.group, false);
    editInline(button.querySelector(".desktop-note-title")!, item.title, async title => {
      if (!await open(id, undefined, false) || currentDocument() !== id) { message("名前を変更できませんでした"); return; }
      const view = workspace.activeView();
      const first = view.state.doc.line(1);
      view.dispatch({ changes: { from: first.from, to: first.to, insert: title } });
      await flush();
    }, () => buttons.get(id));
  }

  const invalidGroupName = (name: string) =>
    /[/\\:]/.test(name) || name.startsWith(".") || /\.poem$/.test(name) ? "グループ名に / \\ : 、先頭の . 、拡張子 .poem は使えません"
      : new TextEncoder().encode(name).length > 255 ? "グループ名が長すぎます" : "";
  const hasGroup = (name: string, except?: string) =>
    groups.some(group => group !== except && group.toLowerCase() === name.toLowerCase());

  // 作る前に名前は聞かない。重複しないデフォルト名ですぐ作り、名前は行から変更する。
  const defaultGroupName = () => {
    let name = "新規グループ", n = 1;
    while (hasGroup(name)) name = `新規グループ ${++n}`;
    return name;
  };

  async function newGroup(): Promise<string | undefined> {
    const created: string = await desktop.notes("createGroup", defaultGroupName());
    groups.push(created);
    groups.sort((a, b) => a.localeCompare(b, "ja"));
    selectedGroup = created;
    render();
    groupItems.get(created)?.row.focus();
    return created;
  }

  function renameGroup(name: string) {
    const entry = groupItems.get(name);
    if (!entry || !groups.includes(name)) return;
    let current = name;
    editInline(entry.row.querySelector(".list-row-label")!, name, async entered => {
      entered = entered.trim();
      if (!entered || entered === name || !groups.includes(name)) return;
      const problem = invalidGroupName(entered) || (hasGroup(entered, name) ? "同じ名前のグループがあります" : "");
      if (problem) { message(problem); return; }
      const next: string = await desktop.notes("renameGroup", name, entered);
      current = next;
      groups[groups.indexOf(name)] = next;
      if (selectedGroup === name) selectGroup(next);
      groups.sort((a, b) => a.localeCompare(b, "ja"));
      for (const item of notes.values()) if (item.group === name) item.group = next;
      for (const entry of [...undoTrash, ...redoTrash]) if (entry.group === name) entry.group = next;
      if (collapsed.delete(name)) collapsed.add(next);
      render();
    }, () => groupItems.get(current)?.row);
  }

  // グループを消すときは確認を出し、中のメモはゴミ箱へ移す(「取り消す」で1件ずつ元のグループへ戻せる)。
  async function deleteGroup(name: string) {
    if (!groups.includes(name) || acting) return;
    const members = [...notes.values()].filter(item => item.group === name);
    if (!await confirmDialog({
      title: `グループ「${name}」を削除しますか?`,
      message: members.length ? `中の${members.length}件のメモはゴミ箱へ移されます。` : undefined,
      confirmLabel: "削除",
      destructive: true,
    })) return;
    if (!groups.includes(name) || acting) return;
    const incomplete = () => message("グループを削除できませんでした");
    for (const item of [...notes.values()].filter(item => item.group === name)) {
      await trash(item.id);
      if (notes.has(item.id)) { incomplete(); return; }
    }
    if (!groups.includes(name) || [...notes.values()].some(item => item.group === name)) { incomplete(); return; }
    await desktop.notes("deleteGroup", name);
    groups.splice(groups.indexOf(name), 1);
    if (selectedGroup === name) selectGroup(undefined);
    collapsed.delete(name);
    render();
    $<HTMLElement>("[data-new-group]").focus();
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
    if (workspace.composing()) return;
    const active = currentDocument() === id;
    // 保存とゴミ箱への移動が終わるまで、このメモを開いているペインでは入力させない。
    for (const view of workspace.viewsOf(id)) view.contentDOM.inert = true;
    try {
      if (!await flush() || pending.has(id)) return;
      const token = await desktop.notes("trash", id);
      trashed.set(token, notes.get(id)?.group ?? "");
      notes.delete(id);
      savedNotes.delete(id);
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
        // 消えたグループのメモを戻すときは、グループも作り直す。
        // 作れなければ、バックエンドが最上位へ戻す。
        if (entry.group && !hasGroup(entry.group)) {
          try {
            const created: string = await desktop.notes("createGroup", entry.group);
            groups.push(created);
            groups.sort((a, b) => a.localeCompare(b, "ja"));
          } catch (error) { console.error(error); }
        }
        const item: NoteFile = await desktop.notes("restore", entry.id, entry.token, entry.group || undefined);
        notes.set(entry.id, summaryOf(item));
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
    "new-note": () => create(selectedGroup && groups.includes(selectedGroup) ? selectedGroup : notes.get(currentDocument())?.group ?? ""),
    "new-note-in-group": (name: string) => create(name),
    "new-group": newGroup,
    "rename-group": renameGroup,
    "delete-group": deleteGroup,
    "move-note": (id: string, group?: string) => move(id, group ?? ""),
    "move-note-new-group": moveToNewGroup,
    "save-notes": async id => {
      // 変更のない文書でも、明示的な保存には結果を表示する。
      if (await flush() && notes.has(id) && !pending.has(id)) {
        savedNotes.add(id);
        updateSaveStatus();
      }
    },
    "reveal-library": () => desktop.notes("reveal"),
    "reveal-note": (id: string) => desktop.notes("reveal", notes.has(id) ? id : undefined),
    "close-tab": async () => closeTab(currentDocument()),
    "rename-note": rename,
    "trash-note": trash,
  };
  function command(action: string, id = currentDocument(), arg?: string) {
    if (!Object.hasOwn(actions, action)) return false;
    // 名前を入力中の操作は、まず入力を確定するだけにする(行の作り直しで入力が消えないように)。
    if (activeEdit) { activeEdit.finish(true, false); return true; }
    if (!document.querySelector("dialog[open]")) Promise.resolve(actions[action]!(id, arg)).catch(report);
    return true;
  }

  // 新規メモの「+」はペインの見出しにあり、workspace.ts から newNote で呼ばれる。
  const newNoteButton = $("[data-new-note-list]");
  newNoteButton.append(iconNode("plus"));
  newNoteButton.addEventListener("click", () => command("new-note"));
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

  workspace.enableTabs({
    title: tabTitle,
    exists,
    open: (group, id, focus) => { open(id, undefined, focus, group).catch(report); },
    closed: id => { discardIfEmpty(id).catch(report); },
    newNote: () => command("new-note"),
  });
  workspace.onActive(updateSelection);
  workspace.onActive(updateSaveStatus);
  workspace.activeView().contentDOM.inert = true;
  const load = async () => {
    const result = await desktop.notes("list") as NoteListResult;
    return result.empty ? await desktop.notes("list", await seeds()) as NoteListResult : result;
  };
  load().then(async (result: NoteListResult) => {
    skipped = result.skipped;
    for (const { text, ...item } of result.notes) notes.set(item.id, text === undefined ? item : { ...item, preview: textPreview(text) });
    groups.push(...result.groups);
    try { for (const name of JSON.parse(localStorage.getItem(collapsedKey) ?? "[]")) collapsed.add(name); } catch {}
    render();
    const saved = localStorage.getItem(lastNote);
    const restored = workspace.restore(exists);
    if (restored) {
      // ペインごとに、前回表示していた文書を開く。
      for (const { group, doc } of restored) {
        // 1つのペインで開けなくても、残りのペインの復元を続ける。
        if (doc) await open(doc, undefined, false, group).catch(report);
        else blank(group);
      }
      if (restored.every(({ doc }) => !doc)) {
        const first = saved && notes.has(saved) ? saved : notes.keys().next().value;
        if (first) await open(first, undefined, false);
      }
    } else {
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
