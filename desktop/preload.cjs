const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("poemDesktop", {
  platform: process.platform,
  wallpaper(command, ...args) {
    return ipcRenderer.invoke("wallpaper", command, ...args);
  },
  cli(command) {
    return ipcRenderer.invoke("cli-install", command);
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
  externalFiles(command, ...args) {
    return ipcRenderer.invoke("external-files", command, ...args);
  },
  openDroppedFile(file) {
    let resolved = "";
    try { resolved = webUtils.getPathForFile(file) || ""; }
    catch { resolved = ""; }
    if (!resolved) return Promise.resolve(null);
    return ipcRenderer.invoke("external-files-drop", resolved);
  },
  onOpenExternalEntry(listener) {
    ipcRenderer.on("open-external-entry", (_event, entry) => listener(entry));
  },
  showNoteMenu(id, context) {
    ipcRenderer.send("note-menu", id, context);
  },
  showHeadingMenu(index, context) {
    ipcRenderer.send("heading-menu", index, context);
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
  onCliRequest(handler) {
    ipcRenderer.on("cli-request", async (_event, id, request) => {
      try {
        const response = await handler(request);
        ipcRenderer.send("cli-response", id, response);
      } catch (error) {
        ipcRenderer.send("cli-response", id, { ok: false, error: String(error?.message || error) });
      }
    });
  },
  onFlushNotes(listener) {
    ipcRenderer.on("flush-notes", async () => {
      let result = false;
      try { result = await listener(); }
      finally { ipcRenderer.send("notes-flushed", result); }
    });
  },
});
