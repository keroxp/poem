const { randomUUID } = require("node:crypto");
const { existsSync, readdirSync, realpathSync, statSync } = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, net, protocol, shell } = require("electron");

const { CliInstaller } = require("./cli-install.cjs");
const { CliServer } = require("./cli-server.cjs");
const { ExternalFiles, externalFormat } = require("./external-files.cjs");
const { Notes } = require("./notes.cjs");
const { Wallpaper, readCliWallpaperFiles } = require("./wallpaper.cjs");

// 開発時は dev.mjs が Vite の開発サーバーとビルド情報を環境変数で渡す。
const devServer = process.env.VITE_DEV_SERVER_URL && new URL(process.env.VITE_DEV_SERVER_URL);
const build = devServer ? JSON.parse(process.env.POEM_DEV_BUILD) : require("./build-info.json");
const rendererPath = path.join(__dirname, "renderer");
const scheme = "poem-app";
const origin = `${scheme}://editor`;
const mac = process.platform === "darwin";
const linuxIcon = process.platform === "linux"
  ? path.join(app.isPackaged ? process.resourcesPath : path.join(__dirname, "assets"), "poem.png")
  : undefined;
let updater;
let editorWindow;
let rendererReady = false;
const pendingOpenFiles = [];
const externalFiles = new ExternalFiles();
let closing;
let closeTimer;
let askingDiscard = false;
let allowClose = false;

app.setName(build.name);
const appData = app.getPath("appData");
app.setPath("userData", path.join(appData, ...(
  build.worktreeId ? ["Poem Worktrees", build.worktreeId] : ["Poem"]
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
      "img-src 'self' data: blob:", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
    ].join("; "));
    return new Response(response.body, { status: response.status, headers });
  });
}

function fromEditor(event) {
  return editorWindow && event.sender === editorWindow.webContents &&
    event.senderFrame === event.sender.mainFrame;
}

// メニューに表示するショートカット(アウトライン・ファイル・編集)。表示専用で、実際のキー処理はエディタが行う。
let outlineShortcuts = {};
function registerOutlineShortcuts() {
  ipcMain.on("set-outline-shortcuts", (event, shortcuts) => {
    if (!fromEditor(event) || !shortcuts || typeof shortcuts !== "object") return;
    const next = {};
    for (const [id, accelerator] of Object.entries(shortcuts)) {
      if (typeof accelerator === "string" && /^(?:(?:Ctrl|Alt|Shift|Cmd|Super)\+)*[^+\s]+$/.test(accelerator)) next[id] = accelerator;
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
      if (mac && typeof accelerator === "string" && /^(?:(?:Ctrl|Alt|Shift|Cmd|Super)\+)*[^+\s]+$/.test(accelerator)) next.shortcuts[id] = accelerator;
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

function registerCliServer() {
  const pending = new Map();
  ipcMain.on("cli-response", (event, id, response) => {
    if (!fromEditor(event) || typeof id !== "string") return;
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    clearTimeout(entry.timer);
    entry.resolve(response);
  });

  function forwardToRenderer(request, timeoutMs = 5000) {
    if (!editorWindow || !rendererReady || editorWindow.webContents.isDestroyed()) {
      return Promise.resolve({ ok: false, error: "Poem のウィンドウが開いていません" });
    }
    const id = randomUUID();
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        pending.delete(id);
        resolve({ ok: false, error: "Poem からの応答がタイムアウトしました" });
      }, timeoutMs);
      pending.set(id, { resolve, timer });
      editorWindow.webContents.send("cli-request", id, request);
    });
  }

  const server = new CliServer(app.getPath("userData"), async request => {
    if (request.command === "app.openFiles") {
      const paths = Array.isArray(request.args?.paths) ? request.args.paths : [];
      if (!paths.length) return { ok: false, error: "開くファイルを指定してください" };
      const resolved = [];
      for (const raw of paths) {
        if (typeof raw !== "string" || !raw) return { ok: false, error: "不正なファイルパスです" };
        const target = path.resolve(raw);
        let stat;
        try {
          stat = statSync(target);
        } catch (error) {
          if (error.code === "ENOENT") return { ok: false, error: `ファイルが見つかりません: ${target}` };
          return { ok: false, error: `ファイルを確認できません: ${target}` };
        }
        if (stat.isDirectory()) return { ok: false, error: `ディレクトリは開けません: ${target}` };
        if (!stat.isFile()) return { ok: false, error: `通常のファイル以外は開けません: ${target}` };
        const format = externalFormat(target);
        if (!format) {
          return { ok: false, error: `対応していないファイル形式です: ${target}（.poem / .md / .markdown のみ）` };
        }
        let real;
        try {
          real = realpathSync(target);
        } catch {
          return { ok: false, error: `ファイルの実体を確認できません: ${target}` };
        }
        if (externalFormat(real) !== format) {
          return { ok: false, error: `対応していないファイル形式です: ${target}（実体の拡張子が一致しません）` };
        }
        resolved.push(target);
      }
      for (const target of resolved) queueOpenFile(target);
      if (!editorWindow) createWindow();
      else {
        if (editorWindow.isMinimized()) editorWindow.restore();
        editorWindow.focus();
      }
      return { ok: true, result: { opened: resolved } };
    }

    if (request.command === "wallpaper.add") {
      if (!editorWindow || !rendererReady || editorWindow.webContents.isDestroyed()) {
        return { ok: false, error: "Poem のウィンドウが開いていません" };
      }
      const loaded = await readCliWallpaperFiles(request.args?.paths, request.args?.name);
      if (!loaded.ok) return loaded;
      return forwardToRenderer({ command: "wallpaper.add", args: { files: loaded.files } }, 15000);
    }

    return forwardToRenderer(request);
  });

  const cliSource = app.isPackaged
    ? path.join(process.resourcesPath, "bin", process.platform === "win32" ? "poem.cmd" : "poem")
    : "";
  const installer = new CliInstaller({ sourcePath: cliSource });
  const cliOps = {
    status: () => installer.status(),
    install: () => installer.install(),
    uninstall: () => installer.uninstall(),
  };
  let cliPending = Promise.resolve();
  ipcMain.handle("cli-install", (event, command) => {
    if (!fromEditor(event) || !Object.hasOwn(cliOps, command)) throw new Error("Invalid CLI install request");
    const op = cliPending.then(() => cliOps[command]());
    cliPending = op.catch(() => {});
    return op;
  });

  server.start().catch(error => console.error("Could not start CLI server", error));
  app.on("will-quit", () => { void server.close(); });
}

function registerWallpaper() {
  const wallpaper = new Wallpaper(app.getPath("userData"));
  let pending = Promise.resolve();
  ipcMain.handle("wallpaper", (event, command, ...args) => {
    if (!fromEditor(event)) throw new Error("Invalid wallpaper request");
    const operation = pending.then(async () => {
      if (command === "list") return wallpaper.list();
      if (command === "add") {
        const [bytes, type = "", name = ""] = args;
        if (!(bytes instanceof Uint8Array) || typeof type !== "string" || typeof name !== "string") {
          throw new Error("Invalid wallpaper request");
        }
        return wallpaper.add(Buffer.from(bytes), type, name);
      }
      if (command === "select") {
        const [id] = args;
        if (typeof id !== "string") throw new Error("Invalid wallpaper request");
        return wallpaper.select(id);
      }
      if (command === "reorder") {
        const [ids] = args;
        if (!Array.isArray(ids) || ids.some(id => typeof id !== "string")) {
          throw new Error("Invalid wallpaper request");
        }
        return wallpaper.reorder(ids);
      }
      if (command === "remove") {
        const [id] = args;
        if (id !== undefined && typeof id !== "string") throw new Error("Invalid wallpaper request");
        return wallpaper.remove(id);
      }
      throw new Error("Invalid wallpaper request");
    });
    pending = operation.catch(() => {});
    return operation;
  });
}

const flushTimeout = 5000;

function finishClose(action) {
  allowClose = true;
  if (action === "quit" && updater?.installing) updater.quitAndInstall();
  else if (action === "quit") app.quit();
  else {
    updater?.cancelInstall();
    editorWindow?.close();
  }
}

// 保存が終わらなかった(失敗した・レンダラーが応答しない)ときに、終了するかどうかを確かめる。
async function confirmDiscard(action) {
  if (askingDiscard || !editorWindow) return;
  askingDiscard = true;
  try {
    const quit = action === "quit";
    const { response } = await dialog.showMessageBox(editorWindow, {
      type: "warning",
      message: "保存できなかった変更があります",
      detail: `このまま${quit ? "終了する" : "閉じる"}と、保存されていない変更は失われます。`,
      buttons: [quit ? "終了しない" : "閉じない", quit ? "保存せずに終了" : "保存せずに閉じる"],
      defaultId: 0,
      cancelId: 0,
    });
    if (response === 1) finishClose(action);
    else updater?.cancelInstall();
  } finally {
    askingDiscard = false;
  }
}

function requestClose(action) {
  if (closing) {
    if (action === "quit") closing = action;
    return;
  }
  if (askingDiscard) return;
  closing = action;
  clearTimeout(closeTimer);
  // レンダラーが応答しなくても、以後の終了要求を受け付けられるようにする。
  closeTimer = setTimeout(() => {
    if (!closing) return;
    const pending = closing;
    closing = undefined;
    confirmDiscard(pending);
  }, flushTimeout);
  editorWindow.webContents.send("flush-notes");
}

function registerNotes() {
  const notes = new Notes(app.getPath("userData"), file => shell.trashItem(file));
  const operations = {
    list: seeds => notes.list(seeds),
    open: id => notes.open(id),
    create: group => notes.create(group),
    createGroup: name => notes.createGroup(name),
    renameGroup: (name, next) => notes.renameGroup(name, next),
    deleteGroup: name => notes.deleteGroup(name),
    move: (id, group) => notes.move(id, group),
    save: (id, text) => notes.save(id, text),
    trash: id => notes.trash(id),
    restore: (id, token, group) => notes.restore(id, token, group),
    reveal: async id => {
      if (id) {
        await notes.open(id);
        shell.showItemInFolder(notes.path(id));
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
        command("開く…", "open-file"),
        command("Finderで表示", "reveal-library"),
      ]).popup({ window: editorWindow });
      return;
    }
    if (!notes.has(id)) return;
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
  ipcMain.on("backdrop-menu", (event, context = {}) => {
    if (!fromEditor(event)) return;
    const rawItems = Array.isArray(context?.items) ? context.items : [];
    const items = rawItems
      .filter(item => item && typeof item.id === "string" && typeof item.label === "string")
      .slice(0, 100);
    const active = typeof context?.active === "string" ? context.active : null;
    const slideshow = context?.slideshow === true;
    const send = (action, id, arg) => () => editorWindow?.webContents.send("editor-command", action, id, arg);
    const template = [];
    if (items.length >= 2) {
      template.push(
        { label: "次の背景", click: send("view:backdrop-next") },
        { label: "前の背景", click: send("view:backdrop-prev") },
        { type: "separator" },
      );
    }
    if (items.length >= 1) {
      template.push({
        label: "壁紙を選択",
        submenu: items.map(item => ({
          label: item.label,
          type: "radio",
          checked: item.id === active,
          click: send("view:backdrop-select", item.id),
        })),
      });
    }
    if (items.length >= 2) {
      template.push({
        label: "スライドショー",
        type: "checkbox",
        checked: slideshow,
        click: send("view:backdrop-slideshow"),
      });
    }
    if (template.length) template.push({ type: "separator" });
    template.push({ label: "背景の設定…", click: send("settings", undefined, "window") });
    Menu.buildFromTemplate(template).popup({ window: editorWindow });
  });
  // アウトラインの見出しの右クリックメニュー。できない操作は灰色にする。
  ipcMain.on("heading-menu", (event, index, context = {}) => {
    if (!fromEditor(event) || !Number.isInteger(index)) return;
    const item = (label, action, enabled = true) => ({
      label, enabled, click: () => editorWindow?.webContents.send("editor-command", `heading:${action}`, String(index)),
    });
    Menu.buildFromTemplate([
      item("名前を変更…", "rename", context?.rename === true),
      { type: "separator" },
      item("上へ移動", "up", context?.up === true),
      item("下へ移動", "down", context?.down === true),
      { type: "separator" },
      item("見出しを上げる", "promote", context?.promote === true),
      item("見出しを下げる", "demote", context?.demote === true),
    ]).popup({ window: editorWindow });
  });
  // 設定画面の壁紙サムネイル右クリックメニュー。
  ipcMain.on("wallpaper-item-menu", (event, id, context = {}) => {
    if (!fromEditor(event) || typeof id !== "string") return;
    const active = context?.active === true;
    const send = (action) => () => editorWindow?.webContents.send("editor-command", action, id);
    const template = [];
    if (!active) {
      template.push({ label: "この壁紙を表示", click: send("wallpaper:select") }, { type: "separator" });
    }
    template.push({ label: "削除", click: send("wallpaper:remove") });
    Menu.buildFromTemplate(template).popup({ window: editorWindow });
  });
  ipcMain.on("notes-flushed", async (event, result) => {
    if (!fromEditor(event) || !closing) return;
    const action = closing;
    closing = undefined;
    clearTimeout(closeTimer);
    if (result === "canceled") {
      updater?.cancelInstall();
      return;
    }
    if (result !== true) {
      await confirmDiscard(action);
      return;
    }
    await notes.tail;
    finishClose(action);
  });
  app.on("before-quit", event => {
    if (editorWindow && !allowClose && !editorWindow.webContents.isCrashed()) {
      event.preventDefault();
      requestClose("quit");
    }
  });
}

function registerExternalFiles() {
  const filters = {
    poem: { name: "Poem", extensions: ["poem"] },
    markdown: { name: "Markdown", extensions: ["md", "markdown"] },
  };
  const operations = {
    async pick() {
      if (!editorWindow) return null;
      const { canceled, filePaths } = await dialog.showOpenDialog(editorWindow, {
        title: "開く",
        properties: ["openFile", "multiSelections"],
        filters: [{ name: "Poem / Markdown", extensions: ["poem", "md", "markdown"] }, filters.poem, filters.markdown],
      });
      if (canceled || !filePaths.length) return null;
      const opened = [];
      for (const filePath of filePaths) {
        if (externalFormat(filePath)) opened.push(await externalFiles.openPath(filePath));
      }
      return opened;
    },
    save: (id, text, force = false) => externalFiles.save(id, text, Boolean(force)),
    async saveAs(id, text) {
      if (!editorWindow || !externalFiles.has(id)) return { canceled: true };
      const format = externalFormat(externalFiles.path(id));
      const { canceled, filePath } = await dialog.showSaveDialog(editorWindow, {
        title: "別名で保存",
        defaultPath: externalFiles.path(id),
        filters: [filters[format]],
      });
      if (canceled || !filePath) return { canceled: true };
      const target = externalFormat(filePath) === format ? filePath : `${filePath}.${filters[format].extensions[0]}`;
      return externalFiles.saveAs(id, target, text);
    },
    reveal: id => {
      const target = externalFiles.path(id);
      if (target) shell.showItemInFolder(target);
    },
    close: id => externalFiles.close(id),
    pauseClose: () => {
      clearTimeout(closeTimer);
    },
  };
  ipcMain.handle("external-files", (event, command, ...args) => {
    if (!fromEditor(event) || !Object.hasOwn(operations, command)) throw new Error("Invalid external file operation");
    if (command === "pauseClose") return operations.pauseClose();
    return externalFiles.run(() => operations[command](...args));
  });
  // ドラッグ&ドロップは preload 内の webUtils.getPathForFile 経由の専用口だけ許可する。
  ipcMain.handle("external-files-drop", (event, filePath) => {
    if (!fromEditor(event) || !externalFormat(filePath)) throw new Error("Invalid dropped file");
    return externalFiles.run(() => externalFiles.openPath(filePath));
  });
}

function sendOpenedFile(filePath) {
  if (!editorWindow || !rendererReady || editorWindow.webContents.isDestroyed()) return;
  externalFiles.run(() => externalFiles.openPath(filePath)).then(entry => {
    if (editorWindow && rendererReady && !editorWindow.webContents.isDestroyed()) {
      editorWindow.webContents.send("open-external-entry", entry);
    }
  }).catch(error => console.error("Could not open external file", error));
}

function queueOpenFile(filePath) {
  if (!externalFormat(filePath)) return;
  if (editorWindow && rendererReady && !editorWindow.webContents.isDestroyed()) {
    sendOpenedFile(filePath);
    if (editorWindow.isMinimized()) editorWindow.restore();
    editorWindow.focus();
  } else {
    pendingOpenFiles.push(filePath);
  }
}

function flushOpenFiles() {
  if (!editorWindow || !rendererReady || editorWindow.webContents.isDestroyed()) return;
  while (pendingOpenFiles.length) {
    sendOpenedFile(pendingOpenFiles.shift());
  }
}

function setMenu() {
  const outline = (label, id) => ({
    label,
    ...(outlineShortcuts[id] ? { accelerator: outlineShortcuts[id], registerAccelerator: false } : {}),
    click: (_item, window) => window?.webContents.send("editor-command", `outline:${id}`),
  });
  // キーは設定画面で変えられるので、エディタから受け取った現在の割り当てを表示だけする(キー処理はエディタが行う)。
  const edit = (label, command) => ({
    label,
    ...(outlineShortcuts[command] ? { accelerator: outlineShortcuts[command], registerAccelerator: false } : {}),
    click: (_item, window) => window?.webContents.send("editor-command", command),
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(mac ? [{
      label: app.name,
      submenu: [
        { role: "about", label: `${app.name}について` },
        ...(updater ? [{ label: "アップデートを確認…", click: () => updater.check() }] : []),
        { type: "separator" },
        edit("設定…", "settings"),
        { type: "separator" },
        { role: "services", label: "サービス" },
        { type: "separator" },
        { role: "hide", label: `${app.name}を隠す` },
        { role: "hideOthers", label: "ほかを隠す" },
        { role: "unhide", label: "すべてを表示" },
        { type: "separator" },
        { role: "quit", label: `${app.name}を終了` },
      ],
    }] : []),
    {
      label: "ファイル",
      submenu: [
        edit("新規メモ", "new-note"),
        edit("開く…", "open-file"),
        { type: "separator" },
        edit("保存", "save-notes"),
        edit("別名で保存…", "save-as-file"),
        edit("タブを閉じる", "close-tab"),
        { type: "separator" },
        edit("ファイルを表示", "reveal-note"),
        edit("保存先を表示", "reveal-library"),
        ...(mac ? [] : [{ type: "separator" }, edit("設定…", "settings"), { role: "quit" }]),
      ],
    },
    {
      label: "編集",
      submenu: [
        edit("取り消す", "undo"),
        edit("やり直す", "redo"),
        { type: "separator" },
        { role: "cut", label: "切り取り" },
        { role: "copy", label: "コピー" },
        { role: "paste", label: "貼り付け" },
        { role: "selectAll", label: "すべて選択" },
        { type: "separator" },
        { label: "本文をコピー", submenu: [
          edit("Markdown", "copy-body:markdown"),
          edit("Scrapbox", "copy-body:scrapbox"),
        ] },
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
    {
      label: "ウィンドウ",
      role: "window",
      submenu: mac
        ? [{ role: "minimize", label: "しまう" }, { role: "zoom", label: "拡大/縮小" }, { type: "separator" }, { role: "front", label: "すべてを手前に移動" }]
        : [{ role: "minimize", label: "最小化" }, { label: "閉じる", click: () => editorWindow?.close() }],
    },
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
    ...(linuxIcon ? { icon: linuxIcon } : {}),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });
  editorWindow = window;
  rendererReady = false;
  allowClose = false;
  window.webContents.on("did-start-navigation", (_event, _url, isInPlace, isMainFrame) => {
    if (isMainFrame && !isInPlace) {
      rendererReady = false;
      externalFiles.clear();
    }
  });
  window.webContents.on("did-finish-load", () => {
    rendererReady = true;
    flushOpenFiles();
  });
  window.on("close", event => {
    if (allowClose || window.webContents.isCrashed()) return;
    event.preventDefault();
    requestClose("window");
  });
  window.on("closed", () => {
    editorWindow = undefined;
    rendererReady = false;
    closing = undefined;
    clearTimeout(closeTimer);
    externalFiles.clear();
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
  for (const arg of process.argv.slice(1)) {
    if (!arg.startsWith("-") && externalFormat(arg) && existsSync(arg)) pendingOpenFiles.push(path.resolve(arg));
  }
  app.on("open-file", (event, filePath) => {
    event.preventDefault();
    queueOpenFile(filePath);
    if (app.isReady() && !editorWindow) createWindow();
  });
  app.on("second-instance", (_event, argv, workingDirectory) => {
    const base = workingDirectory || process.cwd();
    for (const arg of argv.slice(1)) {
      if (arg.startsWith("-") || !externalFormat(arg)) continue;
      const resolved = path.resolve(base, arg);
      if (existsSync(resolved)) queueOpenFile(resolved);
    }
    if (!editorWindow) createWindow();
    else {
      if (editorWindow.isMinimized()) editorWindow.restore();
      editorWindow.focus();
    }
  });
  app.whenReady().then(() => {
    if (!devServer) registerRenderer();
    registerAppearance();
    registerCliServer();
    registerWallpaper();
    registerOutlineShortcuts();
    registerViewMenu();
    registerNotes();
    registerExternalFiles();
    if (mac && app.isPackaged && !build.worktreeId &&
        existsSync(path.join(process.resourcesPath, "app-update.yml")) &&
        require("./updater.cjs").hasTeamSignature(process.execPath)) {
      updater = require("./updater.cjs").createUpdater({
        notify: status => editorWindow?.webContents.send("update-status", status),
        install() {
          if (askingDiscard) updater.cancelInstall();
          else if (editorWindow) requestClose("quit");
          else finishClose("quit");
        },
        onInstallFailed() { allowClose = false; },
      });
      ipcMain.on("update-status", event => {
        if (fromEditor(event)) event.reply("update-status", updater.status);
      });
      ipcMain.on("update-action", (event, phase) => {
        if (fromEditor(event)) updater.act(phase);
      });
      updater.start();
    }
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
