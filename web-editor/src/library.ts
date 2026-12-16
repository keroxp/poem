import { focusTargets } from "./focus-registry.ts";
import { panelsHooks } from "./store/panels.ts";
import { createLibraryRows } from "./stanza/LibraryList.tsx";
import { libraryStore } from "./store/library.ts";
import type { EditorState } from "@codemirror/state";
import { modalOpen } from "./store/dialogs.ts";
import { confirmDialog } from "./confirm-dialog.ts";
import { bodyPreview, decodeNoteFile, encodeNote, encodeNoteAsync, noteIsEmpty, textNoteIsEmpty, textPreview } from "./note-file.ts";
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
export function installLibrary({ desktop, workspace, seeds }: LibraryOptions) {
  const savedNotes = new Set<string>();
  const notes = new Map<string, NoteItem>();
  const rows = createLibraryRows();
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
  let urgentCount = 0;
  let skipped = 0;

  // 操作エラー・競合は文書を切り替えても残す。通常の保存表示は操作中の文書に限る。
  let notice = "";
  function message(text: string) {
    notice = text;
    updateSaveStatus();
  }
  function updateSaveStatus() {
    const id = currentDocument();
    if (id !== emptyDoc && !notes.has(id) && !notice) return;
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

  function persistCollapsed() {
    try { localStorage.setItem(collapsedKey, JSON.stringify([...collapsed])); } catch {}
  }

  function setCollapsed(name: string, value: boolean) {
    if (value) collapsed.add(name); else collapsed.delete(name);
    persistCollapsed();
    libraryStore.actions.collapse(name, value);
  }

  // 最後に選んだフォルダ。ここで新規メモを作ると空のフォルダにも入る。メモを開くと解除する。
  let selectedGroup: string | undefined;
  const selectGroup = (name: string | undefined) => { selectedGroup = name; };

  function render() {
    activeEdit?.finish(true, false);
    rows.preserveFocus(() => libraryStore.actions.sync(groups, collapsed, [...notes.values()].map(item => ({
      id: item.id, group: item.group, label: displayTitle(item),
    })), currentDocument()));
  }

  function updateSelection() {
    libraryStore.actions.select(currentDocument());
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

  function flush(immediate = false) {
    clearTimeout(timer);
    if (immediate) urgentCount++;
    saving = saving.then(async () => {
      try {
        let attempted = false;
        let success = true;
        let conflictTitle: string | undefined;
        for (const [id, state] of [...pending]) {
          if (!notes.has(id) || pending.get(id) !== state) continue;
          try {
            // 通常の自動保存はチャンク分割してメインスレッドを止めず、編集中に次の入力が来たら中断する。
            // 終了時・明示保存・ゴミ箱移動前(immediate)やウィンドウ非表示時は譲らず一気に書き切る。
            const text = urgentCount > 0 || document.hidden
              ? encodeNote(state)
              : await encodeNoteAsync(state, {
                shouldAbort: () => pending.get(id) !== state,
                shouldYield: () => urgentCount === 0 && !document.hidden,
              });
            if (text === undefined) continue;
            attempted = true;
            const saved = await desktop.notes("save", id, text) as { conflict?: boolean } | undefined;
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
            attempted = true;
            success = false;
          }
        }
        // 共通通知は後続の保存中に入力があっても消えないよう、実際に保存を試みた回だけ更新する。
        // 連続した空の flush(blur → visibilitychange 等)で直前の競合・失敗通知を消さない。
        if (!success) message("保存できませんでした。⌘S で再試行");
        else if (conflictTitle) message(`「${conflictTitle}」は外部で変更されていたため、別のファイル(競合)に保存しました`);
        else if (attempted && !pending.size) message(skipped ? `${skipped}件のファイルを開けませんでした` : "");
        return success;
      } finally {
        if (immediate) urgentCount--;
      }
    });
    return saving;
  }

  function scheduleSave() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (workspace.composing()) scheduleSave();
      else if (pending.size) flush();
    }, 700);
  }

  function changed(id: string, state: EditorState) {
    const item = notes.get(id);
    if (!item) return;
    const title = state.doc.line(1).text;
    const preview = title.trim() ? "" : bodyPreview(state.doc);
    if (item.title !== title || item.preview !== preview) {
      const previous = displayTitle(item);
      item.title = title;
      item.preview = preview;
      const label = displayTitle(item);
      if (label !== previous) {
        libraryStore.actions.label(id, label);
        workspace.updateTabTitle(id, label);
      }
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
  function editInline(kind: "note" | "group", key: string, initial: string, commit: (value: string) => Promise<unknown>, refocus: () => void) {
    activeEdit?.finish(true, false);
    libraryStore.actions.edit(kind, key, true);
    const read = rows.startRename(kind, key, initial);
    if (!read) { libraryStore.actions.edit(kind, key, false); return; }
    const finish = (accept: boolean, byKey: boolean) => {
      if (activeEdit !== handle) return;
      activeEdit = undefined;
      const value = read();
      libraryStore.actions.edit(kind, key, false);
      const back = () => { if (byKey) refocus(); };
      if (!accept || value === initial) { back(); return; }
      commit(value).catch(report).finally(back);
    };
    const handle = { finish };
    activeEdit = handle;
  }

  function rename(id: string) {
    const item = notes.get(id);
    if (!item) return;
    if (item.group && collapsed.has(item.group)) setCollapsed(item.group, false);
    editInline("note", id, item.title, async title => {
      if (!await open(id, undefined, false) || currentDocument() !== id) { message("名前を変更できませんでした"); return; }
      const view = workspace.activeView();
      const first = view.state.doc.line(1);
      view.dispatch({ changes: { from: first.from, to: first.to, insert: title } });
      await flush(true);
    }, () => rows.focus("note", id));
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
    rows.focus("group", created);
    return created;
  }

  function renameGroup(name: string) {
    if (!groups.includes(name)) return;
    let current = name;
    editInline("group", name, name, async entered => {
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
      if (collapsed.delete(name)) { collapsed.add(next); persistCollapsed(); }
      render();
    }, () => rows.focus("group", current));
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
    if (collapsed.delete(name)) persistCollapsed();
    render();
    focusTargets.focus("new-group");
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
      if (!await flush(true) || pending.has(id)) return;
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
        if (!rows.focus("note", focusId)) focusTargets.focus(`new-note:${workspace.activeGroup().id}`);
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
        rows.focus("note", entry.id);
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
      if (await flush(true) && notes.has(id) && !pending.has(id)) {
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
    if (!modalOpen()) Promise.resolve(actions[action]!(id, arg)).catch(report);
    return true;
  }

  // 一覧の表示(LibraryList スタンザ)が呼ぶ操作。置くのは App スタンザ。
  const ui = {
    register: rows.register,
    open: (id: string, pin: boolean) => { open(id, undefined, true, workspace.activeGroup(), pin ? "pin" : "preview").catch(report); },
    select: selectGroup,
    add(name: string) {
      selectGroup(name);
      setCollapsed(name, false);
      command("new-note-in-group", name);
    },
    toggle(name: string) {
      selectGroup(name);
      setCollapsed(name, !collapsed.has(name));
    },
    command: (action: string, id?: string, arg?: string) => { command(action, id, arg); },
    menu(id?: string, group?: string) {
      if (!id) desktop.showNoteMenu(undefined, { group });
      else if (notes.has(id)) desktop.showNoteMenu(id, { group: notes.get(id)!.group, groups });
    },
    finish: (accept: boolean, byKey: boolean) => activeEdit?.finish(accept, byKey),
    newGroup: () => { command("new-group"); },
    newNote: () => { command("new-note"); },
  };
  // 一覧の余白を右クリックしたときは、保存先(文書フォルダ)のメニューを出す。
  panelsHooks.sidebarContextMenu = event => {
    if (event.composedPath().some(node => node instanceof HTMLElement && ["BUTTON", "INPUT", "DIALOG"].includes(node.tagName))) return;
    event.preventDefault();
    desktop.showNoteMenu(undefined, { groups });
  };
  async function flushAll() {
    while (pending.size) if (!await flush(true)) return false;
    return true;
  }
  // 別アプリへ移るときは非同期で保存を始め、非表示になったらバックグラウンド遅延を避けて一気に書き切る。
  window.addEventListener("blur", () => { if (pending.size && !workspace.composing()) flush(); });
  document.addEventListener("visibilitychange", () => { if (document.hidden && pending.size && !workspace.composing()) flush(true); });

  const tabSource = {
    title: tabTitle,
    exists,
    open: (group: Group, id: string, focus: boolean) => { open(id, undefined, focus, group).catch(report); },
    closed: (id: string) => { discardIfEmpty(id).catch(report); },
    newNote: () => { command("new-note"); },
  };
  workspace.onActiveDocumentChange(updateSelection);
  workspace.onActiveDocumentChange(updateSaveStatus);
  workspace.activeView().contentDOM.inert = true;
  const load = async () => {
    const result = await desktop.notes("list") as NoteListResult;
    return result.empty ? await desktop.notes("list", await seeds()) as NoteListResult : result;
  };
  const ready = load().then(async (result: NoteListResult) => {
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
    ui, command, changed, updateSelection, tabSource, flushAll, ready,
    has: exists,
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
