// ライブラリ外の Poem / Markdown を一時タブで開き、元の形式で保存する。
import type { EditorState } from "@codemirror/state";
import { confirmDialog } from "./confirm-dialog.ts";
import { choiceDialog } from "./dialog.ts";
import { isExternalFileName, parseExternal, serializeExternal, type ExternalFormat } from "./external-codec.ts";
import { NoteFormatError } from "./note-format.ts";
import { modalOpen } from "./store/dialogs.ts";
import { statusStore } from "./store/status.ts";
import type { ExternalFileEntry, ExternalSaveResult, PoemDesktop } from "./types.ts";
import type { Group, Workspace } from "./workspace.ts";

interface ExternalDoc {
  id: string;
  name: string;
  path: string;
  format: ExternalFormat;
  /** 開いた直後または最後に保存した時点の文字列(Undo で元に戻したときの未保存解除にも使う)。 */
  savedText: string;
  dirty: boolean;
  savedOnce: boolean;
}

interface Options {
  desktop: PoemDesktop & Required<Pick<PoemDesktop, "externalFiles">>;
  workspace: Workspace;
}

export function installExternalDocs({ desktop, workspace }: Options) {
  const docs = new Map<string, ExternalDoc>();
  let notice = "";

  const currentDoc = () => workspace.activeGroup().doc;
  const has = (id: string) => docs.has(id);

  function updateStatus() {
    const id = currentDoc();
    const doc = docs.get(id);
    if (!doc) return;
    const text = doc.dirty ? "未保存（⌘S で保存）" : doc.savedOnce ? "保存済み" : "";
    statusStore.actions.sync({ message: notice || text });
  }

  function showNotice(text: string) {
    notice = text;
    if (docs.has(currentDoc())) updateStatus();
    else statusStore.actions.sync({ message: text });
  }

  function showEntry(entry: ExternalFileEntry, errors: string[]) {
    const group = workspace.activeGroup();
    const existing = docs.get(entry.id);
    if (existing) {
      existing.name = entry.name;
      existing.path = entry.path;
      workspace.show(group, entry.id);
      group.view.focus();
      notice = "";
      updateStatus();
      return;
    }
    let parsed;
    try {
      parsed = parseExternal(entry.name, entry.text);
    } catch (error) {
      if (!(error instanceof NoteFormatError)) console.error(error);
      void desktop.externalFiles("close", entry.id).catch(console.error);
      const detail = error instanceof NoteFormatError ? `。${error.line}行${error.column}桁目の形式が正しくありません` : "";
      errors.push(`「${entry.name}」を開けませんでした${detail}`);
      return;
    }
    const doc: ExternalDoc = {
      id: entry.id,
      name: entry.name,
      path: entry.path,
      format: parsed.format,
      savedText: "",
      dirty: false,
      savedOnce: false,
    };
    docs.set(entry.id, doc);
    workspace.show(group, entry.id, { rows: parsed.rows, mode: parsed.mode });
    const model = workspace.model(entry.id);
    if (model) doc.savedText = serializeExternal(model, doc.format);
    group.view.focus();
    notice = "";
    updateStatus();
  }

  function showEntries(entries: ExternalFileEntry[], errors: string[] = []) {
    for (const entry of entries) showEntry(entry, errors);
    if (errors.length) showNotice(errors.join(" / "));
  }

  async function openPicker() {
    if (modalOpen()) return;
    try {
      const picked = await desktop.externalFiles("pick") as ExternalFileEntry[] | ExternalFileEntry | null;
      if (!picked) return;
      showEntries(Array.isArray(picked) ? picked : [picked]);
    } catch (error) {
      console.error(error);
      showNotice("ファイルを開けませんでした");
    }
  }

  async function openDroppedFiles(files: FileList) {
    const entries: ExternalFileEntry[] = [];
    const errors: string[] = [];
    for (const file of Array.from(files)) {
      if (!isExternalFileName(file.name)) continue;
      try {
        const entry = desktop.openDroppedFile
          ? await desktop.openDroppedFile(file)
          : await desktop.externalFiles("openText", file.name, await file.text()) as ExternalFileEntry | null;
        if (entry) entries.push(entry);
      } catch (error) {
        console.error(error);
        errors.push(`「${file.name}」を開けませんでした`);
      }
    }
    showEntries(entries, errors);
  }

  function changed(id: string, state: EditorState) {
    const doc = docs.get(id);
    if (!doc) return;
    const current = serializeExternal(state, doc.format);
    const dirty = current !== doc.savedText;
    notice = "";
    if (dirty !== doc.dirty) {
      doc.dirty = dirty;
      workspace.refreshTabs();
    }
    updateStatus();
  }

  async function save(id: string, force = false): Promise<boolean> {
    const doc = docs.get(id);
    const model = workspace.model(id);
    if (!doc || !model) return false;
    const text = serializeExternal(model, doc.format);
    try {
      const result = await desktop.externalFiles("save", id, text, force) as ExternalSaveResult;
      if (result?.conflict) {
        const overwrite = await confirmDialog({
          title: `「${doc.name}」は外部で変更されています`,
          message: "このまま上書き保存すると、外部での変更は失われます。上書きしますか？",
          confirmLabel: "上書き保存",
          destructive: true,
        });
        if (!overwrite) return false;
        return await save(id, true);
      }
      if (!result?.saved) return false;
      if (docs.get(id) !== doc) return false;
      doc.savedText = text;
      const latest = workspace.model(id);
      doc.dirty = latest ? serializeExternal(latest, doc.format) !== text : false;
      doc.savedOnce = true;
      if (result.name) doc.name = result.name;
      if (result.path) doc.path = result.path;
      notice = "";
      workspace.refreshTabs();
      updateStatus();
      return true;
    } catch (error) {
      console.error(error);
      showNotice("保存できませんでした。⌘S で再試行");
      return false;
    }
  }

  async function saveAs(id: string): Promise<boolean> {
    const doc = docs.get(id);
    const model = workspace.model(id);
    if (!doc || !model) return false;
    const text = serializeExternal(model, doc.format);
    try {
      const result = await desktop.externalFiles("saveAs", id, text) as ExternalSaveResult;
      if (result?.canceled || !result?.saved) return false;
      if (docs.get(id) !== doc) return false;
      doc.savedText = text;
      const latest = workspace.model(id);
      doc.dirty = latest ? serializeExternal(latest, doc.format) !== text : false;
      doc.savedOnce = true;
      if (result.name) doc.name = result.name;
      if (result.path) doc.path = result.path;
      notice = "";
      workspace.refreshTabs();
      updateStatus();
      return true;
    } catch (error) {
      console.error(error);
      showNotice("別名で保存できませんでした");
      return false;
    }
  }

  async function canClose(id: string): Promise<boolean> {
    const doc = docs.get(id);
    if (!doc || !doc.dirty) return true;
    const choice = await choiceDialog({
      title: `「${doc.name}」の変更を保存しますか？`,
      message: "保存せずに閉じると、変更は失われます。",
      confirmLabel: "保存して閉じる",
      secondaryLabel: "保存せずに閉じる",
      cancelLabel: "キャンセル",
    });
    if (choice === "cancel") return false;
    if (choice === "secondary") return true;
    return await save(id);
  }

  function closed(id: string) {
    if (!docs.delete(id)) return;
    void desktop.externalFiles("close", id).catch(console.error);
  }

  async function confirmBeforeQuit(): Promise<boolean> {
    const dirtyDocs = [...docs.values()].filter(doc => doc.dirty);
    if (!dirtyDocs.length) return true;
    await desktop.externalFiles("pauseClose").catch(() => {});
    for (const doc of dirtyDocs) {
      // 対象のタブを表示してから確認する。
      const group = workspace.groups().find(pane => pane.tabs.includes(doc.id));
      if (group) workspace.show(group, doc.id);
      const choice = await choiceDialog({
        title: `「${doc.name}」の変更を保存しますか？`,
        message: "一時編集中のファイルに未保存の変更があります。",
        confirmLabel: "保存",
        secondaryLabel: "保存しない",
        cancelLabel: "キャンセル",
      });
      if (choice === "cancel") return false;
      if (choice === "confirm" && !await save(doc.id)) return false;
    }
    return true;
  }

  async function reveal(id: string) {
    if (!docs.has(id)) return;
    try {
      await desktop.externalFiles("reveal", id);
    } catch (error) {
      console.error(error);
      showNotice("ファイルを表示できませんでした");
    }
  }

  workspace.onActiveDocumentChange(() => {
    notice = "";
    if (docs.has(currentDoc())) updateStatus();
  });

  // ウィンドウへの外部ファイルのドラッグ&ドロップを受け付ける。
  window.addEventListener("dragover", event => {
    const types = event.dataTransfer?.types;
    if (!types?.includes("Files") || types.includes("application/x-poem-tab")) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  });
  window.addEventListener("drop", event => {
    const files = event.dataTransfer?.files;
    if (!files?.length || event.dataTransfer?.types.includes("application/x-poem-tab")) return;
    if (!Array.from(files).some(file => isExternalFileName(file.name))) return;
    event.preventDefault();
    event.stopPropagation();
    if (modalOpen()) return;
    void openDroppedFiles(files);
  }, true);

  return {
    has,
    isMarkdown: (id: string) => docs.get(id)?.format.kind === "markdown",
    formatLabel: (id: string) => docs.get(id)?.format.kind === "poem" ? "Poem" : has(id) ? "Markdown" : "",
    title: (id: string) => docs.get(id)?.name ?? "",
    tooltip: (id: string) => docs.get(id)?.path ?? "",
    dirty: (id: string) => Boolean(docs.get(id)?.dirty),
    openTab(group: Group, id: string, focus: boolean) {
      if (!docs.has(id)) return;
      workspace.show(group, id);
      if (focus) group.view.focus();
      updateStatus();
    },
    openEntry(entry: ExternalFileEntry) {
      showEntries([entry]);
    },
    canClose,
    closed,
    changed,
    openPicker,
    save,
    saveAs,
    reveal,
    confirmBeforeQuit,
  };
}

export type ExternalDocs = ReturnType<typeof installExternalDocs>;
