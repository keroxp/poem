const { readdirSync } = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { app, BrowserWindow, ipcMain, Menu, nativeTheme, net, protocol, shell } = require("electron");

const { Notes } = require("./notes.cjs");
const { Wallpaper } = require("./wallpaper.cjs");

// 開発時は dev.mjs が Vite の開発サーバーとビルド情報を環境変数で渡す。
const devServer = process.env.VITE_DEV_SERVER_URL && new URL(process.env.VITE_DEV_SERVER_URL);
const build = devServer ? JSON.parse(process.env.POEM_DEV_BUILD) : require("./build-info.json");
const rendererPath = path.join(__dirname, "renderer");
// 既存のエディタ設定が保存されているオリジンを引き継ぐ。
const scheme = "narrative-app";
const origin = `${scheme}://editor`;
const mac = process.platform === "darwin";
let editorWindow;
let closing;
let allowClose = false;

app.setName(build.name);
const appData = app.getPath("appData");
app.setPath("userData", path.join(appData, ...(
  build.worktreeId ? ["Narrative Worktrees", build.worktreeId] : ["Narrative"]
)));
const trialProfile = path.join(appData, ...(
  build.worktreeId ? ["Narrative Electron Worktrees", build.worktreeId] : ["Narrative Electron"]
));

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
      "img-src 'self' data: blob:", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
    ].join("; "));
    return new Response(response.body, { status: response.status, headers });
  });
}

function fromEditor(event) {
  return editorWindow && event.sender === editorWindow.webContents &&
    event.senderFrame === event.sender.mainFrame;
}

// アウトラインメニューに表示するショートカット。表示専用で、実際のキー処理はエディタが行う。
let outlineShortcuts = {};
function registerOutlineShortcuts() {
  ipcMain.on("set-outline-shortcuts", (event, shortcuts) => {
    if (!fromEditor(event) || !mac || !shortcuts || typeof shortcuts !== "object") return;
    const next = {};
    for (const [id, accelerator] of Object.entries(shortcuts)) {
      if (typeof accelerator === "string" && /^(?:(?:Ctrl|Alt|Shift|Cmd)\+)*[^+\s]+$/.test(accelerator)) next[id] = accelerator;
    }
    outlineShortcuts = next;
    setMenu();
  });
}

// 表示メニューのチェックと、表示するショートカット。キー処理と開閉はエディタが行う。
const viewItems = [
  ["sidebar-left", "左サイドバー"],
  ["sidebar-right", "右サイドバー"],
  ["bottom-panel", "下パネル"],
  ["format-bar", "文字装飾バー"],
  ["backdrop", "背景"],
];
// エディタの分割。チェックはなく、ショートカットだけをエディタから受け取る。
const splitItems = [
  ["split-right", "エディタを右に分割"],
  ["split-down", "エディタを下に分割"],
];
let viewState = { checked: { "sidebar-left": true, "format-bar": true }, shortcuts: {} };
function registerViewMenu() {
  ipcMain.on("set-view-menu", (event, state) => {
    if (!fromEditor(event) || !state || typeof state !== "object") return;
    const next = { checked: {}, shortcuts: {} };
    for (const [id] of [...viewItems, ...splitItems]) {
      if (viewItems.some(([item]) => item === id)) next.checked[id] = state.checked?.[id] === true;
      const accelerator = state.shortcuts?.[id];
      if (mac && typeof accelerator === "string" && /^(?:(?:Ctrl|Alt|Shift|Cmd)\+)*[^+\s]+$/.test(accelerator)) next.shortcuts[id] = accelerator;
    }
    viewState = next;
    setMenu();
  });
}

function registerAppearance() {
  ipcMain.on("set-appearance", (event, source, background) => {
    if (!fromEditor(event) ||
        !["light", "dark"].includes(source) ||
        typeof background !== "string" || !/^#[0-9a-f]{6}$/i.test(background)) return;
    nativeTheme.themeSource = source;
    editorWindow.setBackgroundColor(background);
  });

}

function registerWallpaper() {
  const wallpaper = new Wallpaper(app.getPath("userData"));
  let pending = Promise.resolve();
  ipcMain.handle("wallpaper", (event, command, bytes, type = "") => {
    if (!fromEditor(event)) throw new Error("Invalid wallpaper request");
    const operation = pending.then(async () => {
      if (command === "read") return wallpaper.read();
      if (command === "remove") return wallpaper.remove();
      if (command !== "save" || !(bytes instanceof Uint8Array) || typeof type !== "string") throw new Error("Invalid wallpaper request");
      return wallpaper.save(Buffer.from(bytes), type);
    });
    pending = operation.catch(() => {});
    return operation;
  });
}

function requestClose(action) {
  if (closing) {
    if (action === "quit") closing = action;
    return;
  }
  closing = action;
  editorWindow.webContents.send("flush-notes");
}

function registerNotes() {
  const notes = new Notes(app.getPath("userData"), trialProfile);
  const operations = {
    list: seed => notes.list(seed),
    open: id => notes.open(id),
    create: group => notes.create(group),
    createGroup: name => notes.createGroup(name),
    renameGroup: (name, next) => notes.renameGroup(name, next),
    deleteGroup: name => notes.deleteGroup(name),
    move: (id, group) => notes.move(id, group),
    save: file => notes.save(file),
    trash: id => notes.trash(id),
    restore: (id, token, group) => notes.restore(id, token, group),
    reveal: async id => {
      if (id) {
        const file = await notes.existingPath(id);
        await notes.open(id);
        shell.showItemInFolder(file);
      } else {
        const error = await shell.openPath(notes.library);
        if (error) throw new Error(error);
      }
    },
  };
  ipcMain.handle("notes", (event, command, ...args) => {
    if (!fromEditor(event) || !Object.hasOwn(operations, command)) throw new Error("Invalid note operation");
    return notes.run(() => operations[command](...args));
  });
  // context: { group } でグループの行、{ groups, group } でメモの行のメニューを出す。
  ipcMain.on("note-menu", (event, id, context = {}) => {
    if (!fromEditor(event)) return;
    const command = (label, action, arg) => ({
      label, click: () => editorWindow?.webContents.send("editor-command", action, id, arg),
    });
    const groupCommand = (label, action, name, arg) => ({
      label, click: () => editorWindow?.webContents.send("editor-command", action, name, arg),
    });
    const groups = Array.isArray(context.groups) ? context.groups.filter(name => typeof name === "string") : [];
    if (typeof context.group === "string" && id === undefined) {
      const name = context.group;
      Menu.buildFromTemplate([
        groupCommand("新規メモ", "new-note-in-group", name),
        groupCommand("名前を変更…", "rename-group", name),
        { type: "separator" },
        groupCommand("グループを削除…", "delete-group", name),
      ]).popup({ window: editorWindow });
      return;
    }
    if (id === undefined) {
      Menu.buildFromTemplate([
        command("新規グループ", "new-group"),
        command("Finderで表示", "reveal-library"),
      ]).popup({ window: editorWindow });
      return;
    }
    try { notes.path(id); } catch { return; }
    const current = typeof context.group === "string" ? context.group : "";
    const targets = [{ label: "(グループなし)", group: "" }, ...groups.map(name => ({ label: name, group: name }))]
      .filter(target => target.group !== current);
    Menu.buildFromTemplate([
      command("名前を変更…", "rename-note"),
      { label: "グループへ移動", submenu: [
        ...targets.map(target => command(target.label, "move-note", target.group)),
        ...(targets.length ? [{ type: "separator" }] : []),
        command("新規グループ", "move-note-new-group"),
      ] },
      command("Finderで表示", "reveal-note"),
      { type: "separator" },
      command("ゴミ箱に入れる", "trash-note"),
    ]).popup({ window: editorWindow });
  });
  // 下部バーの壁紙ボタンのメニュー。
  ipcMain.on("backdrop-menu", event => {
    if (!fromEditor(event)) return;
    Menu.buildFromTemplate([
      { label: "背景の設定…", click: () => editorWindow?.webContents.send("editor-command", "settings", undefined, "window") },
    ]).popup({ window: editorWindow });
  });
  ipcMain.on("notes-flushed", async (event, success) => {
    if (!fromEditor(event) || !closing) return;
    const action = closing;
    closing = undefined;
    if (success !== true) return;
    await notes.tail;
    allowClose = true;
    if (action === "quit") app.quit();
    else editorWindow.close();
  });
  app.on("before-quit", event => {
    if (editorWindow && !allowClose && !editorWindow.webContents.isCrashed()) {
      event.preventDefault();
      requestClose("quit");
    }
  });
}

function setMenu() {
  const outline = (label, id) => ({
    label,
    ...(outlineShortcuts[id] ? { accelerator: outlineShortcuts[id], registerAccelerator: false } : {}),
    click: (_item, window) => window?.webContents.send("editor-command", `outline:${id}`),
  });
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
    }] : []),
    {
      label: "ファイル",
      submenu: [
        edit("新規メモ", "new-note", "CmdOrCtrl+N"),
        edit("保存", "save-notes", "CmdOrCtrl+S"),
        edit("タブを閉じる", "close-tab", "CmdOrCtrl+W"),
        { type: "separator" },
        edit("ファイルを表示", "reveal-note"),
        edit("保存先を表示", "reveal-library"),
        ...(mac ? [] : [{ type: "separator" }, edit("設定…", "settings", "CmdOrCtrl+,"), { role: "quit" }]),
      ],
    },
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
    {
      label: "アウトライン",
      // キーは設定画面で変えられるので、エディタから受け取った現在の割り当てを表示だけする。
      submenu: [
        outline("字下げ", "indent"),
        outline("字上げ", "outdent"),
        { type: "separator" },
        outline("上へ移動", "move-up"),
        outline("下へ移動", "move-down"),
        outline("子項目ごと複製", "duplicate"),
        outline("行の種類を切り替え", "kind"),
        { type: "separator" },
        outline("行選択を広げる", "line"),
        outline("単語選択を広げる", "grow"),
        outline("すべての一致を選択", "all-matches"),
      ],
    },
    {
      label: "表示",
      submenu: [
        ...viewItems.map(([id, label]) => ({
          label,
          type: "checkbox",
          checked: viewState.checked[id] ?? false,
          ...(viewState.shortcuts[id] ? { accelerator: viewState.shortcuts[id], registerAccelerator: false } : {}),
          click: item => {
            // 背景の状態はレンダラーからの通知で更新する。ダイアログ中・読み込み中や
            // 画像未設定でコマンドが適用されなくても、チェックだけ反転させない。
            if (id === "backdrop") item.checked = viewState.checked[id] ?? false;
            editorWindow?.webContents.send("editor-command", `view:${id}`);
          },
        })),
        { type: "separator" },
        ...splitItems.map(([id, label]) => ({
          label,
          ...(viewState.shortcuts[id] ? { accelerator: viewState.shortcuts[id], registerAccelerator: false } : {}),
          click: () => editorWindow?.webContents.send("editor-command", `view:${id}`),
        })),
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
    transparent: false,
    backgroundColor: "#faf9f6",
    ...(mac ? { titleBarStyle: "hiddenInset", trafficLightPosition: { x: 19, y: 13 } } : {}),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });
  editorWindow = window;
  allowClose = false;
  window.on("close", event => {
    if (allowClose || window.webContents.isCrashed()) return;
    event.preventDefault();
    requestClose("window");
  });
  window.on("closed", () => {
    editorWindow = undefined;
    closing = undefined;
  });
  window.on("page-title-updated", event => event.preventDefault());
  // 開発時はViteのフルリロード(同じオリジンへの再読み込み)だけ許す。
  window.webContents.on("will-navigate", (event, target) => {
    if (!devServer || new URL(target).origin !== devServer.origin) event.preventDefault();
  });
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
  const entry = new URL(devServer ? devServer.href : origin);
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
    if (!devServer) registerRenderer();
    registerAppearance();
    registerWallpaper();
    registerOutlineShortcuts();
    registerViewMenu();
    registerNotes();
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
