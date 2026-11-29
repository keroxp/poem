import {
  defaultKeymap, history, historyKeymap, redo, simplifySelection, temporarilySetTabFocusMode, undo,
} from "@codemirror/commands";
import { EditorState, Prec } from "@codemirror/state";
import { drawSelection, EditorView, keymap, placeholder, scrollPastEnd } from "@codemirror/view";
import { forgetCopy, pasteRich, rememberCopy } from "./clipboard.js";
import { searchExtension, searchKeymap } from "./search.js";
import { handleLinkClick, noteDecorations } from "./decorations.js";
import { format, linkAddress, linkContext, markActive, rubyContext, saveLink, saveRuby, serializeRange } from "./inline.js";
import { createNote, note, noteHistory } from "./note.js";
import {
  arrange, backspace, cycleKind, enter, indent, insertCode,
  activeBlock, selectAllMatches, stepLine, stepWord, toggleBlock,
} from "./outline.js";
import { notationCheck } from "./notation.js";
import { makeLongSample, shortSample } from "./sample.js";
import "./style.css";
import "./desktop.css";
import { installEditorSettings } from "./settings.js";
import { installLibrary } from "./library.js";
import { wordMouseSelection } from "./words.js";
import { installOutlineView } from "./outline-view.js";
import { acceleratorFor, createBindings } from "./keybindings.js";
import { installTools } from "./tools.js";

if (import.meta.env.DEV) (await import("./dev-desktop.js")).installDevDesktop();

const desktop = window.poemDesktop;
const bindings = createBindings();
// OSのアウトラインメニューに、現在のショートカットを表示させる。
const outlineIds = ["indent", "outdent", "move-up", "move-down", "duplicate", "kind", "line", "grow"];
function sendOutlineShortcuts() {
  const shortcuts = {};
  for (const id of outlineIds) {
    const key = bindings.keys(id)[0];
    if (key) shortcuts[id] = acceleratorFor(key);
  }
  desktop?.setOutlineShortcuts?.(shortcuts);
}
if (desktop) {
  sendOutlineShortcuts();
  bindings.subscribe(sendOutlineShortcuts);
}
const sidebar = document.querySelector(".desktop-sidebar");
let layoutApi;
if (desktop) {
  document.documentElement.classList.add("desktop");
  document.documentElement.dataset.platform = desktop.platform;
  sidebar.hidden = false;
  layoutApi = installSidebarLayout();
  installTools(layoutApi);
  document.querySelector(".desktop-format").hidden = false;
}

// 左右のサイドバーの開閉と幅は、再起動後も保つ。
function installSidebarLayout() {
  const root = document.documentElement;
  const key = "poem-sidebar-layout";
    let layout = {};
  try { layout = JSON.parse(localStorage.getItem(key)) ?? {}; } catch {}
  const clamp = (side, size) => Math.min(side.max, Math.max(side.min, Math.round(size)));
  const sides = {
    left: { aside: sidebar, toggle: ".sidebar-toggle:not([data-side])", min: 160, max: 480, open: "sidebarOpen", openDefault: true, variable: "--sidebar-width", width: "width", edge: event => event.clientX, sign: 1, keys: ["ArrowLeft", "ArrowRight"], measure: box => box.width },
    right: { aside: document.querySelector(".desktop-right-sidebar"), toggle: '.sidebar-toggle[data-side="right"]', min: 160, max: 480, open: "rightOpen", openDefault: false, variable: "--right-sidebar-width", width: "rightWidth", edge: event => innerWidth - event.clientX, sign: -1, keys: ["ArrowLeft", "ArrowRight"], measure: box => box.width },
    bottom: { aside: document.querySelector(".desktop-bottom-panel"), toggle: '.sidebar-toggle[data-side="bottom"]', min: 80, max: 520, open: "bottomOpen", openDefault: false, variable: "--bottom-panel-height", width: "bottomHeight", edge: event => innerHeight - event.clientY - 32, sign: -1, keys: ["ArrowUp", "ArrowDown"], measure: box => box.height },
  };
  const apply = (persist = true) => {
    for (const side of Object.values(sides)) {
      const open = layout[side.open] ?? side.openDefault;
      root.dataset[side.open] = String(open);
      side.aside.hidden = false;
      if (layout[side.width]) root.style.setProperty(side.variable, clamp(side, layout[side.width]) + "px");
      else root.style.removeProperty(side.variable);
      document.querySelector(side.toggle).setAttribute("aria-pressed", String(open));
    }
    root.dataset.formatOpen = String(layout.formatOpen ?? true);
    if (persist) {
      localStorage.setItem(key, JSON.stringify(layout));
      sendViewMenu();
    }
  };
  // OSの表示メニューに、開閉の状態と現在のショートカットを伝える。変わったときだけ送る。
  const viewIds = ["sidebar-left", "sidebar-right", "bottom-panel", "zen"];
  let sentMenu = "";
  function sendViewMenu() {
    if (!desktop?.setViewMenu) return;
    const checked = {
      "sidebar-left": layout[sides.left.open] ?? sides.left.openDefault,
      "sidebar-right": layout[sides.right.open] ?? sides.right.openDefault,
      "bottom-panel": layout[sides.bottom.open] ?? sides.bottom.openDefault,
      "format-bar": layout.formatOpen ?? true,
      zen: !anyOpen(),
    };
    const shortcuts = {};
    for (const id of viewIds) {
      const shortcut = bindings.keys(id)[0];
      if (shortcut) shortcuts[id] = acceleratorFor(shortcut);
    }
    const message = JSON.stringify({ checked, shortcuts });
    if (message === sentMenu) return;
    sentMenu = message;
    desktop.setViewMenu({ checked, shortcuts });
  }
  bindings.subscribe(sendViewMenu);
  // ドラッグ中は描画フレームごとに1回だけ反映し、保存は離したときにまとめて行う。
  let dragFrame = 0;
  const applyDrag = () => {
    if (!dragFrame) dragFrame = requestAnimationFrame(() => { dragFrame = 0; apply(false); });
  };
  const endDrag = () => {
    cancelAnimationFrame(dragFrame);
    dragFrame = 0;
    apply();
  };
  const toggle = side => { layout[side.open] = !(layout[side.open] ?? side.openDefault); apply(); };
  // ZEN: バーとパネルをすべて隠し、もう一度で元の開閉に戻す。すべて閉じているときは、直前の状態か、既定(左サイドバーと文字装飾バー)に戻す。
  const anyOpen = () => Object.values(sides).some(side => layout[side.open] ?? side.openDefault) || (layout.formatOpen ?? true);
  function zen() {
    if (anyOpen()) {
      layout.zenRestore = Object.fromEntries([
        ...Object.values(sides).map(side => [side.open, layout[side.open] ?? side.openDefault]),
        ["formatOpen", layout.formatOpen ?? true],
      ]);
      for (const side of Object.values(sides)) layout[side.open] = false;
      layout.formatOpen = false;
    } else {
      const back = layout.zenRestore ?? { [sides.left.open]: true, formatOpen: true };
      for (const side of Object.values(sides)) layout[side.open] = back[side.open] === true;
      layout.formatOpen = back.formatOpen === true;
      delete layout.zenRestore;
    }
    apply();
  }
  for (const side of Object.values(sides)) document.querySelector(side.toggle).addEventListener("click", () => toggle(side));
  const toggles = { "sidebar-left": sides.left, "sidebar-right": sides.right, "bottom-panel": sides.bottom };
  window.addEventListener("keydown", event => {
    if (event.isComposing || document.querySelector("dialog[open]")) return;
    const id = bindings.match(event);
    const side = toggles[id];
    if (!side && id !== "zen") return;
    event.preventDefault();
    event.stopPropagation();
    if (side) toggle(side);
    else zen();
  }, true);
  for (const side of Object.values(sides)) {
    const resizer = side.aside.querySelector(".desktop-sidebar-resizer");
    resizer.addEventListener("pointerdown", event => {
      event.preventDefault();
      resizer.setPointerCapture(event.pointerId);
      resizer.classList.add("dragging");
    });
    resizer.addEventListener("pointermove", event => {
      if (!resizer.hasPointerCapture(event.pointerId)) return;
      layout[side.width] = clamp(side, side.edge(event));
      applyDrag();
    });
    const release = () => {
      if (!resizer.classList.contains("dragging")) return;
      resizer.classList.remove("dragging");
      endDrag();
    };
    resizer.addEventListener("pointerup", release);
    resizer.addEventListener("pointercancel", release);
    resizer.addEventListener("dblclick", () => { delete layout[side.width]; apply(); });
    resizer.addEventListener("keydown", event => {
      const step = { [side.keys[0]]: -16, [side.keys[1]]: 16 }[event.key];
      if (!step) return;
      event.preventDefault();
      layout[side.width] = clamp(side, side.measure(side.aside.getBoundingClientRect()) + step * side.sign);
      apply();
    });
  }
  apply();
  return {
    toggleView(id) {
      if (id === "format-bar") {
        layout.formatOpen = !(layout.formatOpen ?? true);
        apply();
      } else if (id === "zen") zen();
      else if (toggles[id]) toggle(toggles[id]);
    },
    isOpen: name => layout[sides[name].open] ?? sides[name].openDefault,
    setOpen(name, open) {
      layout[sides[name].open] = open;
      apply();
    },
  };
}

const picker = document.querySelector("#sample");
const position = document.querySelector("#position");
const lineCount = document.querySelector("#line-count");
const dialog = document.querySelector("#link-dialog");
const linkLabel = document.querySelector("#link-label");
const addressInput = document.querySelector("#link-address");
const linkError = document.querySelector("#link-error");
const linkRemove = document.querySelector("#link-remove");
const formatNumber = new Intl.NumberFormat("ja");
const documents = new Map();
let activeLink;
let outlineView;
let library;

function updateStatus(view) {
  const { doc, selection } = view.state;
  const head = selection.main.head;
  const line = doc.lineAt(head);
  const positionText = `${formatNumber.format(line.number)}行・${formatNumber.format(head - line.from + 1)}列`;
  const lineCountText = `全 ${formatNumber.format(doc.lines)} 行`;
  if (position.textContent !== positionText) position.textContent = positionText;
  if (lineCount.textContent !== lineCountText) lineCount.textContent = lineCountText;
}

const toolbarMarks = {
  bold: "bold", italic: "italic", underline: "underline", strike: "strike", "inline-code": "code",
  emphasis: "emphasis", ruby: "ruby", link: "link",
};
const toolbarButtons = Array.from(document.querySelectorAll(".editor-actions button[data-action]"))
  .filter(button => button.dataset.action in toolbarMarks || ["quote", "code"].includes(button.dataset.action));

// 文字装飾とブロックの適用状態をツールバーのボタンに反映する。
function updateToolbar(view) {
  const { state } = view;
  const block = activeBlock(state);
  const active = {};
  for (const button of toolbarButtons) {
    const action = button.dataset.action;
    if (!(action in active)) {
      active[action] = action in toolbarMarks
        ? action === "link" ? Boolean(linkContext(view)?.address) : markActive(state, toolbarMarks[action])
        : block === action;
    }
    const pressed = String(active[action]);
    if (button.getAttribute("aria-pressed") !== pressed) button.setAttribute("aria-pressed", pressed);
  }
}

// カーソル移動や入力が続くあいだは、ツールバーの更新を描画フレームごとに1回にまとめる。
let toolbarFrame = 0;
function scheduleToolbar(view) {
  if (toolbarFrame) return;
  toolbarFrame = requestAnimationFrame(() => {
    toolbarFrame = 0;
    updateToolbar(view);
  });
}

const rubyDialog = document.querySelector("#ruby-dialog");
const rubyReading = document.querySelector("#ruby-reading");
const rubyRemove = document.querySelector("#ruby-remove");
let activeRuby;

function editRuby(view) {
  const context = rubyContext(view);
  if (!context || rubyDialog.open || dialog.open) return true;
  activeRuby = { ...context, doc: view.state.doc };
  document.querySelector("#ruby-base").textContent = `対象: ${context.base}`;
  rubyReading.value = context.reading;
  rubyRemove.hidden = !context.reading;
  document.querySelector("#ruby-title").textContent = context.reading ? "ルビを編集" : "ルビを追加";
  document.querySelector("#ruby-save").textContent = context.reading ? "保存" : "追加";
  rubyDialog.showModal();
  rubyReading.focus();
  return true;
}

function copySelection(event, view, cut) {
  const { state } = view;
  if (state.selection.ranges.every(range => range.empty) || view.compositionStarted) return false;
  const text = state.selection.ranges.filter(range => !range.empty)
    .map(range => serializeRange(state, range.from, range.to)).join("\n");
  event.clipboardData.setData("text/plain", text);
  const { main } = state.selection;
  if (state.selection.ranges.length === 1) rememberCopy(state, main.from, main.to, text);
  else forgetCopy();
  event.preventDefault();
  if (cut) view.dispatch({ ...state.replaceSelection(""), userEvent: "delete.cut", scrollIntoView: true });
  return true;
}

function editLink(view) {
  const context = linkContext(view);
  if (!context || dialog.open) return true;
  activeLink = { ...context, doc: view.state.doc };
  linkLabel.value = context.label;
  addressInput.value = context.address;
  linkError.hidden = true;
  addressInput.removeAttribute("aria-invalid");
  linkRemove.hidden = !context.address;
  document.querySelector("#link-title").textContent = context.address ? "リンクを編集" : "リンクを追加";
  document.querySelector("#link-save").textContent = context.address ? "保存" : "追加";
  dialog.showModal();
  addressInput.focus();
  return true;
}

const actions = {
  bold: view => format(view, "bold"),
  italic: view => format(view, "italic"),
  underline: view => format(view, "underline"),
  emphasis: view => format(view, "emphasis"),
  ruby: editRuby,
  strike: view => format(view, "strike"),
  "inline-code": view => format(view, "code"),
  link: editLink,
  code: view => toggleBlock(view, "code"),
  quote: view => toggleBlock(view, "quote"),
  indent: view => indent(view, 1),
  outdent: view => indent(view, -1),
  "move-up": view => arrange(view, false),
  "move-down": view => arrange(view, true),
  duplicate: view => arrange(view, true, true),
  kind: cycleKind,
  line: view => stepLine(view),
  "line-back": view => stepLine(view, false),
  grow: view => stepWord(view),
  "grow-back": view => stepWord(view, false),
  "all-matches": selectAllMatches,
};

// 固定のキー。設定画面では変更できない。
const fixedKeys = [
  { key: "Enter", run: enter },
  // 標準の「下に空行を挿入」は、行の階層や装飾を置き去りにするので使わない。
  { key: "Mod-Enter", run: () => true },
  { key: "Backspace", run: backspace },
  { key: "Tab", run: view => indent(view, 1, true), shift: view => indent(view, -1, true) },
  { key: "Escape", run: view => simplifySelection(view) || temporarilySetTabFocusMode(view) },
];

// 設定画面で割り当てを変えられるコマンド。
const commandRuns = {
  indent: actions.indent,
  outdent: actions.outdent,
  "move-up": actions["move-up"],
  "move-down": actions["move-down"],
  "duplicate-up": view => arrange(view, false, true),
  duplicate: actions.duplicate,
  kind: cycleKind,
  "kind-back": view => cycleKind(view, true),
  "insert-code": insertCode,
  italic: actions.italic,
  underline: actions.underline,
  emphasis: actions.emphasis,
  ruby: actions.ruby,
  link: actions.link,
  grow: actions.grow,
  "grow-back": actions["grow-back"],
  line: actions.line,
  "line-back": actions["line-back"],
};

// 割り当ては保存のたびに変わるので、文書ごとの状態を作り直さずキー入力時に引く。
const customKeys = EditorView.domEventHandlers({
  keydown(event, view) {
    if (event.isComposing || event.keyCode === 229) return false;
    const run = commandRuns[bindings.match(event)];
    if (!run || !run(view)) return false;
    event.preventDefault();
    return true;
  },
});

const extensions = [
  EditorState.allowMultipleSelections.of(true),
  EditorView.lineWrapping,
  EditorView.contentAttributes.of({
    "aria-label": "文書本文",
    "aria-keyshortcuts": "Enter Tab Shift+Tab",
    spellcheck: "false",
  }),
  drawSelection(),
  noteHistory,
  history(),
  searchExtension,
  Prec.high(customKeys),
  Prec.high(keymap.of([...searchKeymap, ...fixedKeys])),
  keymap.of([...defaultKeymap, ...historyKeymap]),
  placeholder("タイトルを入力"),
  noteDecorations,
  notationCheck,
  scrollPastEnd(),
  wordMouseSelection,
  EditorView.domEventHandlers({
    // 選択範囲のコピーとカットには、ルビと傍点を 《》 の記法で含める。
    copy(event, view) {
      return copySelection(event, view, false);
    },
    // アプリ内でコピーした断片は、スタイル(階層・引用・コード・装飾・ルビ)ごと貼り付ける。
    // 《》 記法の文字列は、ルビと傍点に戻す。
    paste(event, view) {
      return pasteRich(event, view);
    },
    cut(event, view) {
      return copySelection(event, view, true);
    },
    click(event) {
      return handleLinkClick(event, openInternal);
    },
    contextmenu(event, view) {
      const anchor = event.target.closest?.("a.note-link");
      if (!anchor) return false;
      const at = view.posAtDOM(anchor);
      const { main } = view.state.selection;
      if (main.empty || main.from < at || main.to > at + anchor.textContent.length) {
        view.dispatch({ selection: { anchor: at } });
      }
      return editLink(view);
    },
  }),
  EditorView.updateListener.of(update => {
    outlineView?.update(update);
    if (update.docChanged || update.selectionSet) updateStatus(update.view);
    if (update.docChanged || update.selectionSet || update.transactions.some(tr => tr.effects.length)) scheduleToolbar(update.view);
    if (library && (update.docChanged || update.transactions.length)) {
      const before = update.startState.field(note);
      const current = update.state.field(note);
      if (update.docChanged || before.rows !== current.rows || before.inline !== current.inline) {
        library.changed(currentSample, update.state);
      }
    }
    if (desktop && update.docChanged && update.changes.touchesRange(0, update.startState.doc.line(1).to)) {
      updateSidebar();
    }
  }),
];

function createDocument(sample, rows) {
  const { doc, extension } = createNote(rows ?? (sample === "long" ? makeLongSample() : shortSample));
  return EditorState.create({ doc, extensions: [extension, ...extensions] });
}

const view = new EditorView({
  state: createDocument("short"),
  parent: document.querySelector("#editor"),
});
let currentSample = "short";
outlineView = desktop ? installOutlineView(view) : null;
const noteButtons = desktop ? Array.from(document.querySelectorAll("[data-sample]")) : [];
updateStatus(view);
updateSidebar();

function updateSidebar() {
  for (const button of noteButtons) {
    const sample = button.dataset.sample;
    const active = currentSample === sample;
    if (active) button.setAttribute("aria-current", "true");
    else button.removeAttribute("aria-current");
    const state = active ? view.state : documents.get(sample)?.state;
    if (state) button.querySelector(".desktop-note-title").textContent = state.doc.line(1).text || "無題";
  }
}

for (const button of noteButtons) {
  button.addEventListener("click", () => {
    if (library && button.dataset.sample === "long") {
      library.openSample();
      return;
    }
    selectSample(button.dataset.sample);
    view.focus();
  });
}

const settings = desktop ? installEditorSettings(view, desktop, bindings) : null;
if (desktop?.notes) {
  library = installLibrary({
    desktop, view, selectDocument: selectSample,
    hasDocument: id => id === currentSample || documents.has(id),
    currentDocument: () => currentSample,
  });
}

desktop?.onEditCommand((command, id) => {
  if (command.startsWith("view:")) {
    layoutApi?.toggleView(command.slice("view:".length));
    return;
  }
  if (library?.command(command, id)) return;
  if (command === "settings") {
    if (!dialog.open) settings.open();
    return;
  }
  if (command.startsWith("outline:")) {
    const action = actions[command.slice("outline:".length)];
    if (action && !document.querySelector("dialog[open]")) {
      view.focus();
      action(view);
    }
    return;
  }
  if (command !== "undo" && command !== "redo") return;
  if (document.querySelector("dialog[open]")) {
    document.execCommand(command);
    return;
  }
  if (library?.history(command)) return;
  view.focus();
  (command === "undo" ? undo : redo)(view);
});

function selectSample(sample, rows) {
  if (currentSample === sample) return;
  library?.invalidateSelection();
  documents.set(currentSample, { state: view.state, scroll: view.scrollSnapshot() });
  currentSample = sample;
  if (sample === "short" || sample === "long") picker.value = sample;
  const saved = documents.get(sample);
  view.setState(saved?.state ?? createDocument(sample, rows));
  view.contentDOM.inert = sample === "empty";
  // 文書を開いていないとき(空の状態)は、文字装飾バーを出さない。
  document.documentElement.dataset.noDocument = String(sample === "empty");
  view.scrollDOM.scrollTop = 0;
  if (saved) view.dispatch({ effects: saved.scroll });
  updateStatus(view);
  updateSidebar();
  outlineView?.refresh();
  library?.updateSelection();
}

function openInternal(title) {
  if (library?.openTitle(title)) return;
  for (const [sample, original] of [["short", shortSample[0].text], ["long", "川沿いの観察ノート"]]) {
    if (library && sample === "short") continue;
    const loaded = sample === currentSample ? view.state : documents.get(sample)?.state;
    if ((loaded?.doc.line(1).text ?? original) === title) {
      selectSample(sample);
      view.focus();
      return;
    }
  }
}

picker.addEventListener("change", () => selectSample(picker.value));

const editorActions = document.querySelector(".editor-actions");
editorActions.addEventListener("mousedown", event => {
  if (event.target.closest("button[data-action]")) event.preventDefault();
});
editorActions.addEventListener("click", event => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const menu = button.closest("details");
  if (menu) menu.open = false;
  const action = actions[button.dataset.action];
  view.focus();
  action(view);
});
document.addEventListener("click", event => {
  for (const menu of editorActions.querySelectorAll("details[open]")) {
    if (!menu.contains(event.target)) menu.open = false;
  }
});
editorActions.addEventListener("keydown", event => {
  if (event.key !== "Escape") return;
  const menu = event.target.closest("details[open]");
  if (!menu) return;
  menu.open = false;
  menu.querySelector("summary").focus();
});

document.querySelector("#link-form").addEventListener("submit", event => {
  event.preventDefault();
  const url = linkAddress(addressInput.value);
  if (!url) {
    linkError.textContent = "有効なリンク先を入力してください。";
    linkError.hidden = false;
    addressInput.setAttribute("aria-invalid", "true");
    addressInput.focus();
    return;
  }
  if (activeLink?.doc === view.state.doc) saveLink(view, activeLink, linkLabel.value || url.href, url);
  dialog.close();
});
linkRemove.addEventListener("click", () => {
  if (activeLink?.doc === view.state.doc) saveLink(view, activeLink, activeLink.label, null);
  dialog.close();
});
document.querySelector("#link-cancel").addEventListener("click", () => dialog.close());
document.querySelector("#ruby-form").addEventListener("submit", event => {
  event.preventDefault();
  if (activeRuby?.doc === view.state.doc) saveRuby(view, activeRuby, rubyReading.value.trim());
  rubyDialog.close();
});
rubyRemove.addEventListener("click", () => {
  if (activeRuby?.doc === view.state.doc) saveRuby(view, activeRuby, "");
  rubyDialog.close();
});
document.querySelector("#ruby-cancel").addEventListener("click", () => rubyDialog.close());
rubyDialog.addEventListener("close", () => {
  activeRuby = undefined;
  view.focus();
});
dialog.addEventListener("close", () => {
  activeLink = undefined;
  view.focus();
});
