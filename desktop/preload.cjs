const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("poemDesktop", {
  platform: process.platform,
  setAppearance(source, background) {
    ipcRenderer.send("set-appearance", source, background);
  },
  setOutlineShortcuts(shortcuts) {
    ipcRenderer.send("set-outline-shortcuts", shortcuts);
  },
  setViewMenu(state) {
    ipcRenderer.send("set-view-menu", state);
  },
  notes(command, ...args) {
    return ipcRenderer.invoke("notes", command, ...args);
  },
  showNoteMenu(id) {
    ipcRenderer.send("note-menu", id);
  },
  onEditCommand(listener) {
    ipcRenderer.on("editor-command", (_event, command, id) => listener(command, id));
  },
  onFlushNotes(listener) {
    ipcRenderer.on("flush-notes", async () => {
      let success = false;
      try { success = await listener(); }
      finally { ipcRenderer.send("notes-flushed", success); }
    });
  },
});
