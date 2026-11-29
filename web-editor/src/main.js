import {
  defaultKeymap, history, historyKeymap, redo, simplifySelection, temporarilySetTabFocusMode, undo,
} from "@codemirror/commands";
import { EditorState, Prec } from "@codemirror/state";
import { drawSelection, EditorView, keymap, placeholder, scrollPastEnd } from "@codemirror/view";
import { handleLinkClick, noteDecorations } from "./decorations.js";
import { format, linkAddress, linkContext, markActive, saveLink } from "./inline.js";
import { createNote, note, noteHistory } from "./note.js";
import {
  arrange, backspace, commandEnter, cycleKind, enter, indent, insertCode,
  activeBlock, selectAllMatches, stepLine, stepWord, toggleBlock,
} from "./outline.js";
import { makeLongSample, shortSample } from "./sample.js";
import "./style.css";
import "./desktop.css";
import { installEditorSettings } from "./settings.js";
import { installLibrary } from "./library.js";
import { wordMouseSelection } from "./words.js";

if (import.meta.env.DEV) (await import("./dev-desktop.js")).installDevDesktop();

const desktop = window.narrativeDesktop;
const sidebar = document.querySelector(".desktop-sidebar");
if (desktop) {
  document.documentElement.classList.add("desktop");
  document.documentElement.dataset.platform = desktop.platform;
  sidebar.hidden = false;
  document.querySelector(".desktop-format").hidden = false;
  const branch = new URLSearchParams(location.search).get("branch");
  if (branch) {
    const build = sidebar.querySelector(".desktop-branch");
    build.textContent = branch;
    build.hidden = false;
  }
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

const toolbarMarks = { bold: "bold", italic: "italic", strike: "strike", "inline-code": "code", link: "link" };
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

const shortcuts = [
  { key: "Enter", run: enter },
  { key: "Mod-Enter", run: commandEnter },
  { key: "Backspace", run: backspace },
  { key: "Tab", run: view => indent(view, 1, true), shift: view => indent(view, -1, true) },
  { key: "Alt-Tab", run: cycleKind, shift: view => cycleKind(view, true) },
  { key: "Mod-[", run: actions.outdent },
  { key: "Mod-]", run: actions.indent },
  { key: "Ctrl-ArrowLeft", run: actions.outdent },
  { key: "Ctrl-ArrowRight", run: actions.indent },
  { key: "Ctrl-ArrowUp", run: actions["move-up"] },
  { key: "Ctrl-ArrowDown", run: actions["move-down"] },
  { key: "Alt-ArrowUp", run: actions["move-up"], shift: view => arrange(view, false, true) },
  { key: "Alt-ArrowDown", run: actions["move-down"], shift: actions.duplicate },
  { key: "Mod-d", run: actions.grow, shift: actions["grow-back"] },
  { key: "Mod-l", run: actions.line, shift: actions["line-back"] },
  { key: "Mod-b", run: actions.bold },
  { key: "Mod-i", run: actions.italic },
  { key: "Mod-k", run: actions.link },
  { key: "Ctrl-Meta-c", run: insertCode },
  { key: "Ctrl-Alt-c", run: insertCode },
  { key: "Escape", run: view => simplifySelection(view) || temporarilySetTabFocusMode(view) },
];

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
  Prec.high(keymap.of(shortcuts)),
  keymap.of([...defaultKeymap, ...historyKeymap]),
  placeholder("タイトルを入力"),
  noteDecorations,
  scrollPastEnd(),
  wordMouseSelection,
  EditorView.domEventHandlers({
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
    if (update.docChanged || update.selectionSet) updateStatus(update.view);
    if (update.docChanged || update.selectionSet || update.transactions.some(tr => tr.effects.length)) updateToolbar(update.view);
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
const noteButtons = desktop ? Array.from(sidebar.querySelectorAll("[data-sample]")) : [];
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
    selectSample(button.dataset.sample);
    view.focus();
  });
}

const settings = desktop ? installEditorSettings(view, desktop) : null;
if (desktop?.notes) {
  library = installLibrary({
    desktop, view, selectDocument: selectSample,
    hasDocument: id => id === currentSample || documents.has(id),
    currentDocument: () => currentSample,
  });
}
sidebar.querySelector(".desktop-settings-button").addEventListener("click", () => settings?.open());

desktop?.onEditCommand((command, id) => {
  if (library?.command(command, id)) return;
  if (command === "settings") {
    if (!dialog.open) settings.open();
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
  view.scrollDOM.scrollTop = 0;
  if (saved) view.dispatch({ effects: saved.scroll });
  updateStatus(view);
  updateSidebar();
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
dialog.addEventListener("close", () => {
  activeLink = undefined;
  view.focus();
});
