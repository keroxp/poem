const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("narrativeDesktop", {
  platform: process.platform,
  setAppearance(source, background) {
    ipcRenderer.send("set-appearance", source, background);
  },
  onEditCommand(listener) {
    ipcRenderer.on("editor-command", (_event, command) => listener(command));
  },
});
