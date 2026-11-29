import { decodeRows, encodeNote } from "./note-file.js";

const seedId = "f3bf0ad0-360e-42a0-818a-1285687fc62e";
const lastNote = "poem-selected-note";

export function installLibrary({ desktop, view, selectDocument, hasDocument, currentDocument }) {
  const list = document.querySelector(".desktop-library");
  const status = document.querySelector("#save-status");
  const renameDialog = document.querySelector("#rename-note");
  const renameInput = renameDialog.querySelector("input");
  const notes = new Map();
  const buttons = new Map();
  const pending = new Map();
  const undoTrash = [], redoTrash = [];
  let requested;
  let timer;
  let saving = Promise.resolve(true);
  let skipped = 0;

  const message = text => { if (status.textContent !== text) status.textContent = text; };
  const displayTitle = note => note.title.trim() || "無題のメモ";

  function report(error) {
    console.error(error);
    message("ファイルを操作できませんでした");
  }

  function render() {
    list.replaceChildren();
    buttons.clear();
    for (const record of notes.values()) {
      const button = document.createElement("button");
      button.type = "button";
      const icon = document.createElement("span");
      icon.className = "desktop-note-icon";
      icon.setAttribute("aria-hidden", "true");
      const title = document.createElement("span");
      title.className = "desktop-note-title";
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
  }

  function blank() {
    selectDocument("empty", [{ text: "" }, { text: "" }]);
    view.contentDOM.inert = true;
  }

  async function open(id, file, focus = true) {
    if (!notes.has(id)) return false;
    const ticket = Symbol();
    requested = ticket;
    const rows = hasDocument(id) ? undefined : decodeRows(file ?? await desktop.notes("open", id));
    if (requested !== ticket || !notes.has(id)) return false;
    selectDocument(id, rows);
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

  function changed(id, state) {
    const item = notes.get(id);
    if (!item) return;
    const title = state.doc.line(1).text;
    if (item.title !== title) {
      item.title = title;
      buttons.get(id).querySelector(".desktop-note-title").textContent = displayTitle(item);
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
    await open(id, file);
  }

  async function rename(id) {
    if (!await open(id, undefined, false)) return;
    renameInput.value = notes.get(id).title;
    renameDialog.showModal();
    renameInput.select();
  }

  renameDialog.querySelector("[data-rename-confirm]").addEventListener("click", () => {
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
      renameDialog.querySelector("[data-rename-confirm]").click();
    }
  });
  renameDialog.querySelector("[data-rename-cancel]").addEventListener("click", () => renameDialog.close());
  renameDialog.addEventListener("close", () => view.focus());

  let acting = false;
  async function archive(id) {
    if (view.compositionStarted) return;
    const active = currentDocument() === id;
    if (active) view.contentDOM.inert = true;
    try {
      if (!await flush() || pending.has(id)) return;
      const token = await desktop.notes("trash", id);
      notes.delete(id);
      pending.delete(id);
      render();
      if (active && currentDocument() === id) {
        const next = notes.keys().next().value;
        if (next) await open(next, undefined, false);
        else blank();
        (buttons.get(next) ?? document.querySelector("[data-new-note]")).focus();
      }
      return token;
    } finally {
      if (currentDocument() !== "empty") view.contentDOM.inert = false;
    }
  }

  async function trash(id) {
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

  async function moveHistory(source, destination, restoring) {
    acting = true;
    try {
      const entry = source.at(-1);
      if (restoring) {
        const item = await desktop.notes("restore", entry.id, entry.token);
        notes.set(entry.id, item);
        render();
        await open(entry.id, item, false);
        buttons.get(entry.id).focus();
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

  const actions = {
    "new-note": create,
    "save-notes": flush,
    "reveal-library": () => desktop.notes("reveal"),
    "reveal-note": id => desktop.notes("reveal", notes.has(id) ? id : undefined),
    "rename-note": rename,
    "trash-note": trash,
  };
  function command(action, id = currentDocument()) {
    if (!Object.hasOwn(actions, action)) return false;
    if (!document.querySelector("dialog[open]")) actions[action](id).catch(report);
    return true;
  }

  document.querySelector("[data-new-note]").addEventListener("click", () => command("new-note"));
  document.querySelector("[data-reveal-library]").addEventListener("click", () => command("reveal-library"));
  desktop.onFlushNotes(async () => {
    while (pending.size) if (!await flush()) return false;
    return true;
  });

  view.contentDOM.inert = true;
  desktop.notes("list", encodeNote(view.state, seedId)).then(async result => {
    skipped = result.skipped;
    for (const item of result.notes) notes.set(item.id, item);
    render();
    const saved = localStorage.getItem(lastNote) ?? localStorage.getItem("narrative-selected-note");
    const first = notes.has(saved) ? saved : notes.keys().next().value;
    if (first) await open(first, undefined, false);
    else blank();
    if (skipped) message(`${skipped}件のファイルを開けませんでした`);
  }).catch(error => {
    view.contentDOM.inert = false;
    report(error);
  });

  return {
    command, changed, updateSelection,
    invalidateSelection() { requested = undefined; },
    openTitle(title) {
      const candidate = [...notes.values()].find(item => displayTitle(item) === title);
      if (!candidate) return false;
      open(candidate.id).catch(report);
      return true;
    },
    history(action) {
      const restoring = action === "undo";
      const source = restoring ? undoTrash : redoTrash;
      if (view.hasFocus || !source.length || acting) return false;
      moveHistory(source, restoring ? redoTrash : undoTrash, restoring).catch(report);
      return true;
    },
  };
}
