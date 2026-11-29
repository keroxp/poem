const { readdirSync } = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { app, BrowserWindow, ipcMain, Menu, nativeTheme, net, protocol, shell } = require("electron");

const build = require("./build-info.json");
const rendererPath = path.join(__dirname, "renderer");
const scheme = "narrative-app";
const origin = `${scheme}://editor`;
const mac = process.platform === "darwin";
let editorWindow;

app.setName(build.name);
app.setPath("userData", path.join(app.getPath("appData"), ...(
  build.worktreeId ? ["Narrative Electron Worktrees", build.worktreeId] : ["Narrative Electron"]
)));

protocol.registerSchemesAsPrivileged([{
  scheme, privileges: { standard: true, secure: true, supportFetchAPI: true },
}]);

function registerRenderer() {
  const assets = new Map([["/", path.join(rendererPath, "index.html")]]);
  for (const name of readdirSync(path.join(rendererPath, "assets"))) {
    assets.set(`/assets/${name}`, path.join(rendererPath, "assets", name));
  }
  protocol.handle(scheme, async request => {
    const url = new URL(request.url);
    const file = url.host === "editor" && assets.get(url.pathname);
    if (!file || request.method !== "GET") return new Response(null, { status: 404 });

    const response = await net.fetch(pathToFileURL(file).href);
    if (url.pathname !== "/") return response;
    const headers = new Headers(response.headers);
    headers.set("Content-Security-Policy", [
      "default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data:", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
    ].join("; "));
    return new Response(response.body, { status: response.status, headers });
  });
}

function registerAppearance() {
  ipcMain.on("set-appearance", (event, source, background) => {
    if (!editorWindow || event.sender !== editorWindow.webContents ||
        event.senderFrame !== event.sender.mainFrame ||
        !["system", "light", "dark"].includes(source) ||
        typeof background !== "string" || !/^#[0-9a-f]{6}$/i.test(background)) return;
    nativeTheme.themeSource = source;
    editorWindow.setBackgroundColor(background);
  });
}

function setMenu() {
  const edit = (label, command, accelerator) => ({
    label,
    accelerator,
    click: (_item, window) => window?.webContents.send("editor-command", command),
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(mac ? [{
      label: app.name,
      submenu: [
        { role: "about" },
        { type: "separator" },
        edit("設定…", "settings", "CmdOrCtrl+,"),
        { type: "separator" },
        { role: "services" },
        { type: "separator" },
        { role: "hide" },
        { role: "hideOthers" },
        { role: "unhide" },
        { type: "separator" },
        { role: "quit" },
      ],
    }] : [{
      label: "ファイル",
      submenu: [edit("設定…", "settings", "CmdOrCtrl+,"), { type: "separator" }, { role: "quit" }],
    }]),
    {
      label: "編集",
      submenu: [
        edit("取り消す", "undo", "CmdOrCtrl+Z"),
        edit("やり直す", "redo", "CmdOrCtrl+Shift+Z"),
        { type: "separator" },
        { role: "cut", label: "切り取り" },
        { role: "copy", label: "コピー" },
        { role: "paste", label: "貼り付け" },
        { role: "selectAll", label: "すべて選択" },
      ],
    },
    { role: "windowMenu", label: "ウィンドウ" },
  ]));
}

function createWindow(background = false) {
  const title = build.worktreeId ? `${build.name} · ${build.branch}` : build.name;
  const window = new BrowserWindow({
    title,
    width: 1180,
    height: 820,
    minWidth: 680,
    minHeight: 480,
    show: false,
    backgroundColor: "#faf9f6",
    ...(mac ? { titleBarStyle: "hiddenInset", trafficLightPosition: { x: 19, y: 20 } } : {}),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });
  editorWindow = window;
  window.on("closed", () => { editorWindow = undefined; });
  window.on("page-title-updated", event => event.preventDefault());
  window.webContents.on("will-navigate", event => event.preventDefault());
  window.webContents.setWindowOpenHandler(({ url }) => {
    const target = new URL(url);
    if (["https:", "http:"].includes(target.protocol) && target.hostname && !target.username && !target.password) {
      shell.openExternal(target.href).catch(error => console.error("Could not open link", error));
    }
    return { action: "deny" };
  });
  window.webContents.session.setPermissionRequestHandler((_contents, permission, callback) => {
    callback(permission === "clipboard-sanitized-write");
  });
  window.once("ready-to-show", () => background ? window.showInactive() : window.show());
  const entry = new URL(origin);
  if (build.worktreeId) entry.searchParams.set("branch", build.branch);
  window.loadURL(entry.href).catch(error => {
    console.error("Could not load the editor", error);
    app.exit(1);
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!editorWindow) createWindow();
    else {
      if (editorWindow.isMinimized()) editorWindow.restore();
      editorWindow.focus();
    }
  });
  app.whenReady().then(() => {
    registerRenderer();
    registerAppearance();
    setMenu();
    app.setAboutPanelOptions({
      applicationName: build.name,
      applicationVersion: app.getVersion(),
      version: `${build.commit}${build.dirty ? " · 未コミット変更あり" : ""}`,
    });
    createWindow(process.argv.includes("--background"));
    app.on("activate", () => { if (!editorWindow) createWindow(); });
  });
  app.on("window-all-closed", () => { if (!mac) app.quit(); });
}
