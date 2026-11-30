import {
  defaultKeymap, history, historyKeymap, redo, simplifySelection, temporarilySetTabFocusMode, undo,
} from "@codemirror/commands";
import { EditorState, Prec } from "@codemirror/state";
import type { Extension } from "@codemirror/state";
import { drawSelection, EditorView, keymap, placeholder, scrollPastEnd } from "@codemirror/view";
import { $, $$ } from "./dom.ts";
import type { Mark, Row } from "./note.ts";
import { copiedRows, forgetCopy, pasteRich, rememberCopy, toHtml } from "./clipboard.ts";
import { searchExtension, searchKeymap } from "./search.ts";
import { handleLinkClick, noteDecorations } from "./decorations.ts";
import { format, linkAddress, linkContext, markActive, rubyContext, saveLink, saveRuby, serializeRange } from "./inline.ts";
import { createNote, note, noteHistory } from "./note.ts";
import {
  arrange, backspace, cycleKind, enter, indent, insertCode,
  activeBlock, selectAllMatches, stepLine, stepWord, toggleBlock,
} from "./outline.ts";
import { notationCheck } from "./notation.ts";
import { makeLongSample, shortSample } from "./sample.ts";
import "./style.css";
import "./desktop.css";
import { installEditorSettings } from "./settings.ts";
import { installLibrary } from "./library.ts";
import { wordMouseSelection } from "./words.ts";
import { installOutlineView } from "./outline-view.ts";
import { acceleratorFor, createBindings } from "./keybindings.ts";
import { installTools } from "./tools.ts";
import type { PoemDesktop } from "./types.ts";

type Side = "left" | "right" | "bottom";
interface SideSpec {
  aside: HTMLElement;
  toggle: string;
  min: number;
  max: number;
  open: string;
  openDefault: boolean;
  variable: string;
  width: string;
  edge(event: PointerEvent): number;
  sign: number;
  keys: [string, string];
  measure(box: DOMRect): number;
}
type Layout = Record<string, any>;
type Command = (view: EditorView) => boolean;

if (import.meta.env.DEV) (await import("./dev-desktop.ts")).installDevDesktop();

const desktop = window.poemDesktop;
const bindings = createBindings();
// OSのアウトラインメニューに、現在のショートカットを表示させる。
const outlineIds = ["indent", "outdent", "move-up", "move-down", "duplicate", "kind", "line", "grow"];
function sendOutlineShortcuts() {
  const shortcuts: Record<string, string> = {};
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
const sidebar = $(".desktop-sidebar");
let layoutApi: ReturnType<typeof installSidebarLayout> | undefined;
if (desktop) {
  document.documentElement.classList.add("desktop");
  document.documentElement.dataset.platform = desktop.platform;
  sidebar.hidden = false;
  layoutApi = installSidebarLayout();
  installTools(layoutApi);
  $(".desktop-format").hidden = false;
}

// 左右のサイドバーの開閉と幅は、再起動後も保つ。
function installSidebarLayout() {
  const root = document.documentElement;
  const key = "poem-sidebar-layout";
  let layout: Layout = {};
  try { layout = JSON.parse(localStorage.getItem(key) ?? "null") ?? {}; } catch {}
  const clamp = (side: SideSpec, size: number) => Math.min(side.max, Math.max(side.min, Math.round(size)));
  const sides: Record<Side, SideSpec> = {
    left: { aside: sidebar, toggle: ".sidebar-toggle:not([data-side])", min: 160, max: 480, open: "sidebarOpen", openDefault: true, variable: "--sidebar-width", width: "width", edge: (event: PointerEvent) => event.clientX, sign: 1, keys: ["ArrowLeft", "ArrowRight"], measure: (box: DOMRect) => box.width },
    right: { aside: $(".desktop-right-sidebar"), toggle: '.sidebar-toggle[data-side="right"]', min: 160, max: 480, open: "rightOpen", openDefault: false, variable: "--right-sidebar-width", width: "rightWidth", edge: (event: PointerEvent) => innerWidth - event.clientX, sign: -1, keys: ["ArrowLeft", "ArrowRight"], measure: (box: DOMRect) => box.width },
    bottom: { aside: $(".desktop-bottom-panel"), toggle: '.sidebar-toggle[data-side="bottom"]', min: 80, max: 520, open: "bottomOpen", openDefault: false, variable: "--bottom-panel-height", width: "bottomHeight", edge: (event: PointerEvent) => innerHeight - event.clientY - 32, sign: -1, keys: ["ArrowUp", "ArrowDown"], measure: (box: DOMRect) => box.height },
  };
  const apply = (persist = true) => {
    for (const side of Object.values(sides)) {
      const open = layout[side.open] ?? side.openDefault;
      root.dataset[side.open] = String(open);
      side.aside.hidden = false;
      if (layout[side.width]) root.style.setProperty(side.variable, clamp(side, layout[side.width]) + "px");
      else root.style.removeProperty(side.variable);
      $(side.toggle).setAttribute("aria-pressed", String(open));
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
    const shortcuts: Record<string, string> = {};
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
  const toggle = (side: SideSpec) => { layout[side.open] = !(layout[side.open] ?? side.openDefault); apply(); };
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
  for (const side of Object.values(sides)) $(side.toggle).addEventListener("click", () => toggle(side));
  const toggles: Record<string, SideSpec> = { "sidebar-left": sides.left, "sidebar-right": sides.right, "bottom-panel": sides.bottom };
  window.addEventListener("keydown", event => {
    if (event.isComposing || document.querySelector("dialog[open]")) return;
    const id = bindings.match(event);
    const side = id ? toggles[id] : undefined;
    if (!side && id !== "zen") return;
    event.preventDefault();
    event.stopPropagation();
    if (side) toggle(side);
    else zen();
  }, true);
  for (const side of Object.values(sides)) {
    const resizer = $(".desktop-sidebar-resizer", side.aside);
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
      const step = ({ [side.keys[0]]: -16, [side.keys[1]]: 16 } as Record<string, number>)[event.key];
      if (!step) return;
      event.preventDefault();
      layout[side.width] = clamp(side, side.measure(side.aside.getBoundingClientRect()) + step * side.sign);
      apply();
    });
  }
  apply();
  return {
    toggleView(id: string) {
      if (id === "format-bar") {
        layout.formatOpen = !(layout.formatOpen ?? true);
        apply();
      } else if (id === "zen") zen();
      else if (toggles[id]) toggle(toggles[id]);
    },
    isOpen: (name: Side) => layout[sides[name].open] ?? sides[name].openDefault,
    setOpen(name: Side, open: boolean) {
      layout[sides[name].open] = open;
      apply();
    },
  };
}

const picker = $<HTMLSelectElement>("#sample");
const position = $("#position");
const lineCount = $("#line-count");
const dialog = $<HTMLDialogElement>("#link-dialog");
const linkLabel = $<HTMLInputElement>("#link-label");
const addressInput = $<HTMLInputElement>("#link-address");
const linkError = $("#link-error");
const linkRemove = $("#link-remove");
const formatNumber = new Intl.NumberFormat("ja");
interface Saved { state: EditorState; scroll: ReturnType<EditorView["scrollSnapshot"]> }
interface Context { from: number; to: number; doc: EditorState["doc"] }
const documents = new Map<string, Saved>();
let activeLink: (ReturnType<typeof linkContext> & Context) | undefined;
let outlineView: ReturnType<typeof installOutlineView> | null | undefined;
let library: ReturnType<typeof installLibrary> | undefined;

function updateStatus(view: EditorView) {
  const { doc, selection } = view.state;
  const head = selection.main.head;
  const line = doc.lineAt(head);
  const positionText = `${formatNumber.format(line.number)}行・${formatNumber.format(head - line.from + 1)}列`;
  const lineCountText = `全 ${formatNumber.format(doc.lines)} 行`;
  if (position.textContent !== positionText) position.textContent = positionText;
  if (lineCount.textContent !== lineCountText) lineCount.textContent = lineCountText;
}

const toolbarMarks: Record<string, Mark> = {
  bold: "bold", italic: "italic", underline: "underline", strike: "strike", "inline-code": "code",
  emphasis: "emphasis", ruby: "ruby", link: "link",
};
const toolbarButtons = $$<HTMLButtonElement>(".editor-actions button[data-action]")
  .filter(button => button.dataset.action! in toolbarMarks || ["quote", "code"].includes(button.dataset.action!));

// 文字装飾とブロックの適用状態をツールバーのボタンに反映する。
function updateToolbar(view: EditorView) {
  const { state } = view;
  const block = activeBlock(state);
  const active: Record<string, boolean> = {};
  for (const button of toolbarButtons) {
    const action = button.dataset.action!;
    if (!(action in active)) {
      active[action] = action in toolbarMarks
        ? action === "link" ? Boolean(linkContext(view)?.address) : markActive(state, toolbarMarks[action]!)
        : block === action;
    }
    const pressed = String(active[action]);
    if (button.getAttribute("aria-pressed") !== pressed) button.setAttribute("aria-pressed", pressed);
  }
}

// カーソル移動や入力が続くあいだは、ツールバーの更新を描画フレームごとに1回にまとめる。
let toolbarFrame = 0;
function scheduleToolbar(view: EditorView) {
  if (toolbarFrame) return;
  toolbarFrame = requestAnimationFrame(() => {
    toolbarFrame = 0;
    updateToolbar(view);
  });
}

const rubyDialog = $<HTMLDialogElement>("#ruby-dialog");
const rubyReading = $<HTMLInputElement>("#ruby-reading");
const rubyRemove = $("#ruby-remove");
let activeRuby: (NonNullable<ReturnType<typeof rubyContext>> & { doc: EditorState["doc"] }) | undefined;

function editRuby(view: EditorView) {
  const context = rubyContext(view);
  if (!context || rubyDialog.open || dialog.open) return true;
  activeRuby = { ...context, doc: view.state.doc };
  $("#ruby-base").textContent = `対象: ${context.base}`;
  rubyReading.value = context.reading;
  rubyRemove.hidden = !context.reading;
  $("#ruby-title").textContent = context.reading ? "ルビを編集" : "ルビを追加";
  $("#ruby-save").textContent = context.reading ? "保存" : "追加";
  rubyDialog.showModal();
  rubyReading.focus();
  return true;
}

function copySelection(event: ClipboardEvent, view: EditorView, cut: boolean) {
  const { state } = view;
  if (state.selection.ranges.every(range => range.empty) || view.compositionStarted) return false;
  const ranges = state.selection.ranges.filter(range => !range.empty);
  const text = ranges.map(range => serializeRange(state, range.from, range.to)).join("\n");
  event.clipboardData!.setData("text/plain", text);
  // リッチテキストを読む貼り付け先(テキストエディットなど)で、リスト・引用・コードの見栄えを保つ。
  event.clipboardData!.setData("text/html", ranges
    .map(range => toHtml(copiedRows(state, range.from, range.to), state.doc.lineAt(range.from).number === 1)).join(""));
  const { main } = state.selection;
  if (state.selection.ranges.length === 1) rememberCopy(state, main.from, main.to, text);
  else forgetCopy();
  event.preventDefault();
  if (cut) view.dispatch({ ...state.replaceSelection(""), userEvent: "delete.cut", scrollIntoView: true });
  return true;
}

function editLink(view: EditorView) {
  const context = linkContext(view);
  if (!context || dialog.open) return true;
  activeLink = { ...context, doc: view.state.doc };
  linkLabel.value = context.label;
  addressInput.value = context.address;
  linkError.hidden = true;
  addressInput.removeAttribute("aria-invalid");
  linkRemove.hidden = !context.address;
  $("#link-title").textContent = context.address ? "リンクを編集" : "リンクを追加";
  $("#link-save").textContent = context.address ? "保存" : "追加";
  dialog.showModal();
  addressInput.focus();
  return true;
}

const actions: Record<string, Command> = {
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
const fixedKeys: { key: string; run: Command; shift?: Command }[] = [
  { key: "Enter", run: enter },
  // 標準の「下に空行を挿入」は、行の階層や装飾を置き去りにするので使わない。
  { key: "Mod-Enter", run: () => true },
  { key: "Backspace", run: backspace },
  { key: "Tab", run: view => indent(view, 1, true), shift: view => indent(view, -1, true) },
  { key: "Escape", run: view => simplifySelection(view) || temporarilySetTabFocusMode(view) },
];

// 設定画面で割り当てを変えられるコマンド。
const commandRuns: Record<string, Command> = {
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
    const id = bindings.match(event);
    const run = id ? commandRuns[id] : undefined;
    if (!run || !run(view)) return false;
    event.preventDefault();
    return true;
  },
});

const extensions: Extension[] = [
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
      const anchor = (event.target as Element).closest?.("a.note-link");
      if (!anchor) return false;
      const at = view.posAtDOM(anchor);
      const { main } = view.state.selection;
      if (main.empty || main.from < at || main.to > at + anchor.textContent!.length) {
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

function createDocument(sample: string, rows?: Row[]) {
  const { doc, extension } = createNote(rows ?? (sample === "long" ? makeLongSample() : shortSample));
  return EditorState.create({ doc, extensions: [extension, ...extensions] });
}

const view = new EditorView({
  state: createDocument("short"),
  parent: $("#editor"),
});
let currentSample = "short";
outlineView = desktop ? installOutlineView(view) : null;
const noteButtons = desktop ? $$<HTMLButtonElement>("[data-sample]") : [];
updateStatus(view);
updateSidebar();

function updateSidebar() {
  for (const button of noteButtons) {
    const sample = button.dataset.sample;
    const active = currentSample === sample;
    if (active) button.setAttribute("aria-current", "true");
    else button.removeAttribute("aria-current");
    const state = active ? view.state : documents.get(sample!)?.state;
    if (state) button.querySelector(".desktop-note-title")!.textContent = state.doc.line(1).text || "無題";
  }
}

for (const button of noteButtons) {
  button.addEventListener("click", () => {
    if (library && button.dataset.sample === "long") {
      library.openSample();
      return;
    }
    selectSample(button.dataset.sample!);
    view.focus();
  });
}

const settings = desktop ? installEditorSettings(view, desktop, bindings) : null;
if (desktop?.notes) {
  library = installLibrary({
    desktop: desktop as PoemDesktop & Required<Pick<PoemDesktop, "notes">>, view, selectDocument: selectSample,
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
    if (!dialog.open) settings!.open();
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

function selectSample(sample: string, rows?: Row[]) {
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

function openInternal(title: string | null) {
  if (title === null) return;
  if (library?.openTitle(title)) return;
  for (const [sample, original] of [["short", shortSample[0]!.text], ["long", "川沿いの観察ノート"]]) {
    if (library && sample === "short") continue;
    const loaded = sample === currentSample ? view.state : documents.get(sample!)?.state;
    if ((loaded?.doc.line(1).text ?? original) === title) {
      selectSample(sample);
      view.focus();
      return;
    }
  }
}

picker.addEventListener("change", () => selectSample(picker.value));

const editorActions = $(".editor-actions");
editorActions.addEventListener("mousedown", event => {
  if ((event.target as Element).closest("button[data-action]")) event.preventDefault();
});
editorActions.addEventListener("click", event => {
  const button = (event.target as Element).closest<HTMLElement>("button[data-action]");
  if (!button) return;
  const menu = button.closest("details");
  if (menu) menu.open = false;
  const action = actions[button.dataset.action!]!;
  view.focus();
  action(view);
});
document.addEventListener("click", event => {
  for (const menu of $$<HTMLDetailsElement>("details[open]", editorActions)) {
    if (!menu.contains(event.target as Node)) menu.open = false;
  }
});
editorActions.addEventListener("keydown", event => {
  if (event.key !== "Escape") return;
  const menu = (event.target as Element).closest<HTMLDetailsElement>("details[open]");
  if (!menu) return;
  menu.open = false;
  $("summary", menu).focus();
});

$("#link-form").addEventListener("submit", event => {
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
$("#link-cancel").addEventListener("click", () => dialog.close());
$("#ruby-form").addEventListener("submit", event => {
  event.preventDefault();
  if (activeRuby?.doc === view.state.doc) saveRuby(view, activeRuby, rubyReading.value.trim());
  rubyDialog.close();
});
rubyRemove.addEventListener("click", () => {
  if (activeRuby?.doc === view.state.doc) saveRuby(view, activeRuby, "");
  rubyDialog.close();
});
$("#ruby-cancel").addEventListener("click", () => rubyDialog.close());
rubyDialog.addEventListener("close", () => {
  activeRuby = undefined;
  view.focus();
});
dialog.addEventListener("close", () => {
  activeLink = undefined;
  view.focus();
});
