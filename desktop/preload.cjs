const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("poemDesktop", {
  platform: process.platform,
  wallpaper(command, ...args) {
    return ipcRenderer.invoke("wallpaper", command, ...args);
  },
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
  showNoteMenu(id, context) {
    ipcRenderer.send("note-menu", id, context);
  },
  showBackdropMenu(context) {
    ipcRenderer.send("backdrop-menu", context);
  },
  showWallpaperItemMenu(id, context) {
    ipcRenderer.send("wallpaper-item-menu", id, context);
  },
  onUpdateStatus(listener) {
    ipcRenderer.on("update-status", (_event, status) => listener(status));
    ipcRenderer.send("update-status");
  },
  updateAction(phase) {
    ipcRenderer.send("update-action", phase);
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
