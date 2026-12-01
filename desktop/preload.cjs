const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("poemDesktop", {
  platform: process.platform,
  wallpaper(command, bytes, type) {
    return ipcRenderer.invoke("wallpaper", command, bytes, type);
  },
  setAppearance(source, background) {
    ipcRenderer.send("set-appearance", source, background);
  },
  setWindowTransparency(enabled) {
    ipcRenderer.send("set-window-transparency", enabled);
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
  showNoteMenu(id, context) {
    ipcRenderer.send("note-menu", id, context);
  },
  onEditCommand(listener) {
    ipcRenderer.on("editor-command", (_event, command, id, arg) => listener(command, id, arg));
  },
  onFlushNotes(listener) {
    ipcRenderer.on("flush-notes", async () => {
      let success = false;
      try { success = await listener(); }
      finally { ipcRenderer.send("notes-flushed", success); }
    });
  },
});
