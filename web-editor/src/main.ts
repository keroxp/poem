import { defaultKeymap, simplifySelection, temporarilySetTabFocusMode } from "@codemirror/commands";
import { EditorState, Prec } from "@codemirror/state";
import type { Extension } from "@codemirror/state";
import { drawSelection, EditorView, keymap, scrollPastEnd } from "@codemirror/view";
import { copiedRows, forgetCopy, pasteRich, rememberCopy, rowsPayload, rowsType, toHtml } from "./clipboard.ts";
import { findNext, findPrevious, openSearchPanel, replaceAll } from "@codemirror/search";
import { openReplace, searchExtension, searchKeymap } from "./search.ts";
import { handleLinkClick, noteDecorations } from "./decorations.ts";
import { blankNote } from "./note-file.ts";
import { format, linkContext, markActive, rubyContext, saveLink, saveRuby, serializeRange } from "./inline.ts";
import { modeOf, note, readRows } from "./note.ts";
import {
  arrange, backspace, cycleKind, enter, indent, insertCode, insertLineBelow,
  activeBlock, activeHeading, activeList, selectAllMatches, setHeading, stepLine, stepWord, toggleBlock, toggleHeading, toggleList,
} from "./outline.ts";
import { findingCommands, notationCheck, refreshFindings } from "./notation.ts";
import "./style.css";
import "./desktop.css";
import "./list.css";
import "./dialog.css";
import { attributeDialog } from "./attribute-dialog.ts";
import { installEditorSettings } from "./settings.ts";
import { installExternalDocs, type ExternalDocs } from "./external-docs.ts";
import { installLibrary } from "./library.ts";
import { wordMouseSelection } from "./words.ts";
import { outlineStore } from "./store/outline.ts";
import { installOutlineView } from "./outline-view.ts";
import { hintsStore } from "./store/hints.ts";
import { acceleratorFor, createBindings, formatKey } from "./keybindings.ts";
import { installTools } from "./tools.ts";
import { toMarkdown, toScrapbox } from "./export-text.ts";
import { inFieldOutsideEditor, shortcutsBlocked } from "./shortcuts.ts";
import { modalOpen } from "./store/dialogs.ts";
import { Workspace } from "./stanza/Workspace.tsx";
import { App } from "./stanza/App.tsx";
import { toolsStore } from "./store/tools.ts";
import { Dialogs } from "./stanza/Dialogs.tsx";
import { RadioMenu } from "./stanza/RadioMenu.tsx";
import { WallpaperLayer } from "./stanza/WallpaperLayer.tsx";
import { workspaceStore } from "./store/workspace.ts";
import type { PoemDesktop } from "./types.ts";
import { activeEditor, bindActiveEditor } from "./active-editor.ts";
import type { SplitDirection } from "./workspace.ts";
import { createWorkspace, emptyDoc } from "./workspace.ts";
import type { PanelLayout } from "./panel-layout.ts";
import { clampSize, editorMinHeight, editorMinWidth, fitSize, parseLayout } from "./panel-layout.ts";
import { shapeDefaultsCss } from "./theme.ts";
import { radioMenu } from "./radio-menu.ts";
import { panelsHooks, panelsStore } from "./store/panels.ts";
import { root as poeticRoot } from "./poetic-root.ts";
import { appActionsContext } from "./app-actions.context.ts";
import { createToolbarStore, headingChoices } from "./store/toolbar.ts";
import { StatusBar } from "./stanza/StatusBar.tsx";
import { cursorStatus, initialStatus, statusStore } from "./store/status.ts";
import "./ui.css";

// デスクトップモックを使わないブラウザ表示にも、同じ形状の既定値を適用する。
const uiDefaults = new CSSStyleSheet();
uiDefaults.replaceSync(shapeDefaultsCss());
document.adoptedStyleSheets = [...document.adoptedStyleSheets, uiDefaults];

type Side = "left" | "right" | "bottom";
interface SideSpec {
  name: Side;
  rect(): DOMRect;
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
  /** このパネルに使ってよい大きさの上限(エディタの最小サイズを残した残り)。 */
  room(): number;
}
type Command = (view: EditorView) => boolean;

if (import.meta.env.DEV) (await import("./dev-desktop.ts")).installDevDesktop();

const desktop = window.poemDesktop;
const bindings = createBindings();
// ボタンのツールチップに、現在の割り当てを添える。
function syncHints() {
  const hint = (label: string, id: string) => {
    const key = bindings.keys(id)[0];
    return key ? `${label}（${formatKey(key)}）` : label;
  };
  hintsStore.actions.sync({
    newNote: hint("新規メモ", "new-note"),
    closeTab: hint("タブを閉じる", "close-tab"),
    replaceToggle: hint("置換を表示", "replace"),
    findPrevious: hint("前の一致", "find-prev"),
    findNext: hint("次の一致", "find-next"),
    replaceAll: hint("すべて置換", "replace-all"),
  });
}
syncHints();
bindings.subscribe(syncHints);
// OSのアウトラインメニューに、現在のショートカットを表示させる。
const outlineIds = ["settings", "new-note", "open-file", "save-notes", "close-tab", "undo", "redo", "indent", "outdent", "move-up", "move-down", "duplicate", "kind", "line", "grow", "all-matches"];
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
let layoutApi: ReturnType<typeof installSidebarLayout> | undefined;
let toolImpl: ReturnType<typeof installTools> | undefined;
if (desktop) {
  document.documentElement.classList.add("desktop");
  document.documentElement.dataset.platform = desktop.platform;
  panelsStore.actions.sync({ desktop: true });
  desktop.onUpdateStatus?.(status => panelsStore.actions.update(status));
  panelsHooks.update = phase => desktop.updateAction?.(phase);
  layoutApi = installSidebarLayout();
  toolImpl = installTools(layoutApi);
}

// 左右のサイドバーの開閉と幅は、再起動後も保つ。
function installSidebarLayout() {
  const root = document.documentElement;
  const key = "poem-sidebar-layout";
  // 保存する値は min〜max に収める。表示する値は、さらにウィンドウ内にエディタの最小サイズを残す(room)。
  const clamp = (side: SideSpec, size: number) => clampSize(side.min, side.max, size);
  const fit = (side: SideSpec, size: number) => fitSize(side.min, side.max, size, side.room());
  // 開いている他方のパネルが占める幅(実測)。閉じていれば 0。
  const shownWidth = (side: SideSpec) => root.dataset[side.open] === "true" ? side.measure(side.rect()) : 0;
  const sides: Record<Side, SideSpec> = {
    left: { name: "left", rect: () => panelsHooks.panelRect.left?.() ?? new DOMRect(), min: 160, max: 480, open: "sidebarOpen", openDefault: true, variable: "--sidebar-width", width: "width", edge: (event: PointerEvent) => event.clientX, sign: 1, keys: ["ArrowLeft", "ArrowRight"], measure: (box: DOMRect) => box.width, room: () => innerWidth - editorMinWidth - shownWidth(sides.right) },
    right: { name: "right", rect: () => panelsHooks.panelRect.right?.() ?? new DOMRect(), min: 160, max: 480, open: "rightOpen", openDefault: false, variable: "--right-sidebar-width", width: "rightWidth", edge: (event: PointerEvent) => innerWidth - event.clientX, sign: -1, keys: ["ArrowLeft", "ArrowRight"], measure: (box: DOMRect) => box.width, room: () => innerWidth - editorMinWidth - shownWidth(sides.left) },
    bottom: { name: "bottom", rect: () => panelsHooks.panelRect.bottom?.() ?? new DOMRect(), min: 80, max: 520, open: "bottomOpen", openDefault: false, variable: "--bottom-panel-height", width: "bottomHeight", edge: (event: PointerEvent) => innerHeight - event.clientY - 32, sign: -1, keys: ["ArrowUp", "ArrowDown"], measure: (box: DOMRect) => box.height, room: () => innerHeight - 32 - editorMinHeight },
  };
  const layout: PanelLayout = parseLayout(localStorage.getItem(key));
  const apply = (persist = true) => {
    for (const side of Object.values(sides)) {
      const open = layout[side.open] ?? side.openDefault;
      root.dataset[side.open] = String(open);
      panelsStore.actions.sync({ [side.name]: open });
      if (side.name === "bottom") statusStore.actions.sync({ bottom: open });
    }
    // 幅は左右の関係で決まるので、二回に分けて当てる(一回目の結果を、もう一方の実測に使うため)。
    for (let pass = 0; pass < 2; pass++) {
      for (const side of Object.values(sides)) {
        if (layout[side.width] !== undefined) root.style.setProperty(side.variable, fit(side, layout[side.width]) + "px");
        else root.style.removeProperty(side.variable);
      }
    }
    root.dataset.formatOpen = String(layout.formatOpen ?? true);
    if (persist) {
      localStorage.setItem(key, JSON.stringify(layout));
      sendViewMenu();
    }
  };
  // OSの表示メニューに、開閉の状態と現在のショートカットを伝える。変わったときだけ送る。
  const viewIds = ["sidebar-left", "sidebar-right", "bottom-panel", "format-bar", "split-right", "split-down", "backdrop"];
  // 壁紙と背景透過の状態は設定(settings.ts)が持ち、変わるたびに setBackdropChecked で受け取る。
  let backdropChecked = false;
  let sentMenu = "";
  function sendViewMenu() {
    if (!desktop?.setViewMenu) return;
    const checked = {
      "sidebar-left": layout[sides.left.open] ?? sides.left.openDefault,
      "sidebar-right": layout[sides.right.open] ?? sides.right.openDefault,
      "bottom-panel": layout[sides.bottom.open] ?? sides.bottom.openDefault,
      "format-bar": layout.formatOpen ?? true,
      backdrop: backdropChecked,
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
  const toggles: Record<string, SideSpec> = { "sidebar-left": sides.left, "sidebar-right": sides.right, "bottom-panel": sides.bottom };
  function updateToggleTitles() {
    const title = (label: string, id: string) => {
      const key = bindings.keys(id)[0];
      return key ? `${label}（${formatKey(key)}）` : label;
    };
    panelsStore.actions.sync({ leftTitle: title("左サイドバーを開閉", "sidebar-left"), rightTitle: title("アウトラインを開閉", "sidebar-right"), settingsTitle: title("設定", "settings") });
  }
  updateToggleTitles();
  bindings.subscribe(updateToggleTitles);
  window.addEventListener("keydown", event => {
    if (shortcutsBlocked(event, modalOpen)) return;
    const id = bindings.match(event);
    if (id === "format-bar") {
      event.preventDefault();
      event.stopPropagation();
      layout.formatOpen = !(layout.formatOpen ?? true);
      apply();
      return;
    }
    const side = id ? toggles[id] : undefined;
    if (!side) return;
    event.preventDefault();
    event.stopPropagation();
    toggle(side);
  }, true);
  // パネル端のつまみ(Panels スタンザ)から届く操作。
  panelsHooks.toggle = name => toggle(sides[name]);
  panelsHooks.resizeDown = () => {};
  panelsHooks.resizeMove = (name, event) => {
    const side = sides[name];
    layout[side.width] = clamp(side, side.edge(event));
    applyDrag();
  };
  panelsHooks.resizeEnd = () => endDrag();
  panelsHooks.resizeReset = name => { delete layout[sides[name].width]; apply(); };
  panelsHooks.resizeKey = (name, event) => {
    const side = sides[name];
    const step = ({ [side.keys[0]]: -16, [side.keys[1]]: 16 } as Record<string, number>)[event.key];
    if (!step) return;
    event.preventDefault();
    layout[side.width] = clamp(side, side.measure(side.rect()) + step * side.sign);
    apply();
  };
  apply();
  // ウィンドウの大きさが変わったら、エディタの最小サイズを残すように表示を当て直す(保存はしない)。
  window.addEventListener("resize", () => apply(false));
  return {
    toggleView(id: string) {
      if (id === "format-bar") {
        layout.formatOpen = !(layout.formatOpen ?? true);
        apply();
      } else if (toggles[id]) toggle(toggles[id]);
    },
    setBackdropChecked(checked: boolean) {
      backdropChecked = checked;
      sendViewMenu();
    },
    /** 画面の部品が描かれたあと、実測が要る幅を当て直す(保存はしない)。 */
    refresh: () => apply(false),
    isOpen: (name: Side) => layout[sides[name].open] ?? sides[name].openDefault,
    setOpen(name: Side, open: boolean) {
      layout[sides[name].open] = open;
      apply();
    },
    getState() {
      return {
        left: { open: layout[sides.left.open] ?? sides.left.openDefault, width: layout.width ?? null },
        right: { open: layout[sides.right.open] ?? sides.right.openDefault, width: layout.rightWidth ?? null },
        bottom: { open: layout[sides.bottom.open] ?? sides.bottom.openDefault, height: layout.bottomHeight ?? null },
        formatBar: layout.formatOpen ?? true,
      };
    },
    applyPatch(patch: {
      left?: { open?: boolean; width?: number | null };
      right?: { open?: boolean; width?: number | null };
      bottom?: { open?: boolean; height?: number | null };
      formatBar?: boolean;
    }) {
      for (const name of ["left", "right", "bottom"] as const) {
        const entry = patch[name];
        if (!entry) continue;
        const spec = sides[name];
        if (typeof entry.open === "boolean") layout[spec.open] = entry.open;
        const rawSize = name === "bottom" ? (entry as { height?: number | null }).height : (entry as { width?: number | null }).width;
        if (rawSize === null) delete layout[spec.width];
        else if (typeof rawSize === "number" && Number.isFinite(rawSize)) layout[spec.width] = clamp(spec, rawSize);
      }
      if (typeof patch.formatBar === "boolean") layout.formatOpen = patch.formatBar;
      apply();
    },
  };
}

let outlineView: ReturnType<typeof installOutlineView> | null | undefined;
let library: ReturnType<typeof installLibrary> | undefined;
let externalDocs: ExternalDocs | undefined;

function updateStatusTitles() {
  function title(label: string, id: string) {
    const key = bindings.keys(id)[0];
    return key ? `${label}（${formatKey(key)}）` : label;
  }
  statusStore.actions.sync({
    bottomTitle: title(initialStatus.bottomTitle, "bottom-panel"),
    backdropTitle: title(initialStatus.backdropTitle, "backdrop"),
    outlineTitle: title(initialStatus.outlineTitle, "toggle-prose"),
  });
}

function updateStatus(view: EditorView) {
  const { doc, selection } = view.state;
  const head = selection.main.head;
  const line = doc.lineAt(head);
  const format = externalDocs?.formatLabel(workspace.activeGroup().doc);
  statusStore.actions.sync(cursorStatus(line.number, head - line.from + 1, doc.lines, modeOf(view.state) === "outline", format));
}

const toolbars = new WeakMap<EditorView, ReturnType<typeof createToolbarStore>>();

function runAction(view: EditorView, name: string) {
  view.focus();
  actions[name]!(view);
}

function updateToolbar(view: EditorView) {
  const group = workspace.groups().find(item => item.view === view);
  const store = toolbars.get(view);
  if (!store && !group) return;
  const { state } = view;
  const onTitle = state.doc.lineAt(state.selection.main.to).number === 1;
  const level = onTitle || !desktop ? 0 : activeHeading(state);
  const block = activeBlock(state);
  const list = desktop && activeList(state);
  const next = {
    onTitle, heading: headingChoices.find(choice => choice.value === level)?.label ?? "—",
    bold: markActive(state, "bold"), italic: markActive(state, "italic"),
    underline: markActive(state, "underline"), strike: markActive(state, "strike"),
    "inline-code": markActive(state, "code"), emphasis: markActive(state, "emphasis"),
    ruby: markActive(state, "ruby"), link: Boolean(linkContext(view)?.address),
    "bullet-list": list === "bullet", "numbered-list": list === "numbered",
    quote: block === "quote", code: block === "code",
  };
  store?.actions.sync(next);
  // 文字装飾バーはペインのスタンザが描く。表示に要る値はワークスペースの状態に置く。
  if (group && workspaceStore.get().panes[group.id]) {
    const current = workspaceStore.get().panes[group.id]!.toolbar;
    if ((Object.keys(next) as (keyof typeof next)[]).some(key => next[key] !== current[key])) {
      workspaceStore.actions.patch({ [group.id]: { toolbar: { ...current, ...next } } });
    }
  }
}

// カーソル移動や入力が続くあいだは、ツールバーの更新を描画フレームごとに1回にまとめる。
let toolbarFrame = 0;
const toolbarViews = new Set<EditorView>();
function scheduleToolbar(view: EditorView) {
  toolbarViews.add(view);
  if (toolbarFrame) return;
  toolbarFrame = requestAnimationFrame(() => {
    toolbarFrame = 0;
    for (const target of toolbarViews) updateToolbar(target);
    toolbarViews.clear();
  });
}

function editRuby(view: EditorView) {
  const context = rubyContext(view);
  if (!context) return true;
  const { doc } = view.state;
  void attributeDialog({
    kind: "ruby", ...context,
    save(reading) {
      if (doc === view.state.doc) saveRuby(view, context, reading);
    },
  }, () => view.focus());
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
  if (state.selection.ranges.length === 1) {
    rememberCopy(state, main.from, main.to, text);
    event.clipboardData!.setData(rowsType, rowsPayload(state, main.from, main.to, text));
  }
  else forgetCopy();
  event.preventDefault();
  if (cut) view.dispatch({ ...state.replaceSelection(""), userEvent: "delete.cut", scrollIntoView: true });
  return true;
}

function isMarkdownView(view: EditorView) {
  const group = workspace.groups().find(group => group.view === view);
  return Boolean(group && externalDocs?.isMarkdown(group.doc));
}

function editLink(view: EditorView) {
  const context = linkContext(view);
  if (!context) return true;
  const { doc } = view.state;
  void attributeDialog({
    kind: "link", ...context, allowRelative: isMarkdownView(view),
    save(label, url) {
      if (doc === view.state.doc) saveLink(view, context, label, url);
    },
  }, () => view.focus());
  return true;
}

// 操作中の文書の種類(アウトライン・文章)を切り替える。同じ文書を開いているペインすべてに反映し、保存する。
function toggleProse(view: EditorView) {
  const group = workspace.groups().find(candidate => candidate.view === view);
  if (!group || group.doc === emptyDoc || view.compositionStarted) return false;
  workspace.setMode(group.doc, modeOf(view.state) === "prose" ? "outline" : "prose");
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
  "toggle-prose": toggleProse,
  "heading-1": view => toggleHeading(view, 1),
  "heading-2": view => toggleHeading(view, 2),
  "heading-3": view => toggleHeading(view, 3),
  "bullet-list": view => toggleList(view, false),
  "numbered-list": view => toggleList(view, true),
};

// 固定のキー。設定画面では変更できない。
const fixedKeys: { key: string; run: Command; shift?: Command }[] = [
  { key: "Enter", run: enter },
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
  bold: actions.bold,
  italic: actions.italic,
  underline: actions.underline,
  emphasis: actions.emphasis,
  ruby: actions.ruby,
  strike: actions.strike,
  "inline-code": actions["inline-code"],
  link: actions.link,
  code: actions.code,
  quote: actions.quote,
  "toggle-prose": actions["toggle-prose"],
  "insert-line-below": insertLineBelow,
  "heading-1": actions["heading-1"],
  "heading-2": actions["heading-2"],
  "heading-3": actions["heading-3"],
  "bullet-list": actions["bullet-list"],
  "numbered-list": actions["numbered-list"],
  "all-matches": actions["all-matches"],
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
  searchExtension,
  Prec.high(customKeys),
  Prec.high(keymap.of([...searchKeymap, ...fixedKeys])),
  keymap.of(defaultKeymap),
  EditorView.contentAttributes.compute(["doc"], state => state.doc.line(1).length ? {} as Record<string, string> : { "aria-placeholder": "タイトルを入力" }),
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
      return pasteRich(event, view, isMarkdownView(view));
    },
    cut(event, view) {
      return copySelection(event, view, true);
    },
    // OSの取り消し(コンテキストメニューなど)も、文書の履歴で行う。
    beforeinput(event, view) {
      const run = event.inputType === "historyUndo" ? workspace.undo : event.inputType === "historyRedo" ? workspace.redo : null;
      if (!run) return false;
      event.preventDefault();
      run(view);
      return true;
    },
    click(event) {
      return handleLinkClick(event);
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
  // 状況表示・ツールバー・アウトラインは、操作中のペインのエディタだけを映す。
  // 文字装飾バーはペインごとにあるので、どのエディタの更新でも反映する。
  EditorView.updateListener.of(update => {
    if (update.docChanged || update.selectionSet || update.transactions.some(tr => tr.effects.length)) scheduleToolbar(update.view);
    if (update.view !== activeEditor()) return;
    outlineView?.update(update);
    if (update.docChanged || update.selectionSet || modeOf(update.startState) !== modeOf(update.state)) updateStatus(update.view);
  }),
];

const splitIds: Record<string, SplitDirection> = { "split-right": "right", "split-down": "down" };
const workspace = createWorkspace({
  toolbar: Boolean(desktop),
  extensions,
  rows: () => [{ text: "" }, { text: "" }],
  mode: "prose",
  splitTitle(direction) {
    const id = direction === "right" ? "split-right" : "split-down";
    const label = direction === "right" ? "エディタを右に分割" : "エディタを下に分割";
    const key = bindings.keys(id)[0];
    return key ? `${label}（${formatKey(key)}）` : label;
  },
});
// ペインの見出し・タブ・文字装飾バー・エディタの置き場は Workspace スタンザが描く。
poeticRoot.mount(WallpaperLayer, document.body);
poeticRoot.mount(Dialogs, document.body);
poeticRoot.mount(RadioMenu, document.body);
const headingMenu = radioMenu();
const paneOf = (pane: string) => workspace.groups().find(group => group.id === pane);
poeticRoot.mount(Workspace, document.body, { props: {
  run: ({ name, pane }) => { const group = paneOf(pane); if (group) runAction(group.view, name); },
  heading(pane, button) {
    const group = paneOf(pane);
    if (!group) return;
    const { view } = group;
    // メニューを開いたままペインが閉じても、閉じる側の処理が例外にならないようにする。
    const set = (expanded: boolean) => {
      const current = workspaceStore.get().panes[pane];
      if (current) workspaceStore.actions.patch({ [pane]: { toolbar: { ...current.toolbar, expanded } } });
    };
    // このメニューが開いている間だけ、ペインが閉じたら持ち主のいなくなったメニューも閉じる。
    // 閉じ方によらず expanded(false) が必ず呼ばれるので、そこで購読を外す。
    let watch: AbortController | undefined;
    headingMenu.toggle(button, {
      expanded: expanded => {
        set(expanded);
        watch?.abort();
        watch = undefined;
        if (!expanded) return;
        watch = new AbortController();
        workspaceStore.subscribe(state => { if (!state.panes[pane]) headingMenu.close(); }, { signal: watch.signal });
      },
      items: headingChoices, current: activeHeading(view.state), align: "start",
      select(level) {
        setHeading(view, level);
        view.focus();
      },
    });
  },
} });
const view = workspace.activeView;
bindActiveEditor(view);
workspace.show(workspace.activeGroup(), "draft");
outlineView = desktop ? installOutlineView(view, outlineStore, {
  panel: () => toolsStore.get().sides.outline,
  subscribe: listener => { toolsStore.subscribe(listener); },
}) : null;
refreshFindings(view());
updateStatus(view());
updateStatusTitles();
bindings.subscribe(updateStatusTitles);

// 本文の変更は文書ごとに1回だけ届く(同じ文書を複数のペインで開いていても)。
workspace.onModelChange((id, state, tr) => {
  const before = tr.startState.field(note), current = state.field(note);
  const edited = tr.docChanged || before.rows !== current.rows || before.inline !== current.inline || modeOf(tr.startState) !== modeOf(state);
  if (externalDocs?.has(id)) {
    if (edited) externalDocs.changed(id, state);
    return;
  }
  if (library && edited) library.changed(id, state);
});

// 操作中のペイン、またはそのペインで表示する文書が変わったとき。
workspace.onActiveChange(() => {
  const current = view();
  refreshFindings(current);
  updateStatus(current);
  scheduleToolbar(current);
  outlineView?.refresh();
});

statusStore.actions.sync({ desktop: Boolean(desktop) });
poeticRoot.mount(StatusBar, document.body, {
  props: {
    state: statusStore,
    toggleBottom: () => layoutApi?.toggleView("bottom-panel"),
    toggleOutline: () => { toggleProse(view()); },
    toggleBackdrop: () => settings?.toggleBackdrop(),
    openWindow: () => settings?.open("window"),
    backdropMenu() {
      if (desktop?.showBackdropMenu) desktop.showBackdropMenu(settings?.backdropMenuContext());
      else settings?.open("window");
    },
  },
});

const settings = desktop ? installEditorSettings(workspace, desktop, bindings, {
  onBackdropChange(active) {
    statusStore.actions.sync({ backdrop: active });
    layoutApi?.setBackdropChecked(active);
  },
  layout: layoutApi && toolImpl ? {
    getState: () => ({ panels: layoutApi.getState(), tools: toolImpl.getState() }),
    applyPatch(patch: Record<string, unknown>) {
      // 道具移動が自動でパネルを開く挙動のあとに、明示的な panels 指定を適用する。
      if (patch.tools) toolImpl.applyPatch(patch.tools as Parameters<typeof toolImpl.applyPatch>[0]);
      if (patch.panels) layoutApi.applyPatch(patch.panels as Parameters<typeof layoutApi.applyPatch>[0]);
    },
  } : undefined,
}) : null;
if (desktop?.externalFiles) {
  externalDocs = installExternalDocs({
    desktop: desktop as PoemDesktop & Required<Pick<PoemDesktop, "externalFiles">>, workspace,
  });
}
if (desktop?.notes) {
  library = installLibrary({
    desktop: desktop as PoemDesktop & Required<Pick<PoemDesktop, "notes">>, workspace,
    seeds: async () => import.meta.env.DEV ? (await import("./sample.ts")).sampleNotes() : [blankNote],
  });
  const libTabs = library.tabSource;
  workspace.enableTabs({
    title: id => externalDocs?.has(id) ? externalDocs.title(id) : libTabs.title(id),
    exists: id => Boolean(externalDocs?.has(id) || libTabs.exists(id)),
    open: (group, id, focus) => {
      if (externalDocs?.has(id)) externalDocs.openTab(group, id, focus);
      else libTabs.open(group, id, focus);
    },
    closed: id => {
      if (externalDocs?.has(id)) externalDocs.closed(id);
      else libTabs.closed(id);
    },
    newNote: () => libTabs.newNote(),
    temporary: id => Boolean(externalDocs?.has(id)),
    dirty: id => Boolean(externalDocs?.dirty(id)),
    tooltip: id => externalDocs?.has(id) ? externalDocs.tooltip(id) : libTabs.title(id),
    canClose: id => externalDocs?.has(id) ? externalDocs.canClose(id) : true,
  });
  desktop.onFlushNotes(async () => {
    const flushed = await library!.flushAll();
    if (!flushed) return false;
    if (externalDocs && !await externalDocs.confirmBeforeQuit()) return "canceled";
    return true;
  });
  desktop.onOpenExternalEntry?.(entry => {
    void (library?.ready ?? Promise.resolve()).then(() => {
      if (!modalOpen()) externalDocs?.openEntry(entry);
    });
  });
}

// 画面の骨組み(サイドバー・上部バー・タイトル帯)。一覧・道具・設定の操作は、ここまでに用意したものを渡す。
const browserToolbar = createToolbarStore();
if (!desktop) toolbars.set(view(), browserToolbar);
const none = () => {};
const libraryUi = library?.ui ?? { register: none, open: none, select: none, add: none, toggle: none, command: none, menu: none, finish: none, newGroup: none, newNote: none };
const toolUi = toolImpl ?? { toggleCollapse: none, openMenu: none, splitMeasure: () => ({ start: 0, total: 1 }), splitRatio: none, splitRelease: none };
poeticRoot.mount(App, document.body, {
  props: {
    browserToolbar, browserRun: ({ name }) => runAction(view(), name), browserCopy: copyBody,
  },
  context: [appActionsContext.provide({
    ...libraryUi, ...toolUi,
    outlineJump: index => outlineView?.jump(index),
    outlineToggle: index => outlineStore.actions.toggle(index),
    outlineMove: (sources, gap, level) => outlineView?.move(sources, gap, level),
    outlineMenu: index => {
      if (outlineView) desktop?.showHeadingMenu?.(index, outlineView.menuFor(index));
    },
    findingJump: findingCommands.jump, findingFix: findingCommands.fix, findingMore: findingCommands.more,
    openSettings: () => settings?.open(),
  })],
});
layoutApi?.refresh();
if (!desktop) updateToolbar(view());

function split(direction: SplitDirection) {
  if (modalOpen()) return;
  workspace.split(direction);
}

// 分割のキーは、フォーカスがエディタの外(一覧など)にあっても効かせる。
if (desktop) {
  window.addEventListener("keydown", event => {
    if (shortcutsBlocked(event, modalOpen)) return;
    const id = bindings.match(event);
    const direction = id ? splitIds[id] : undefined;
    if (!direction) return;
    event.preventDefault();
    event.stopPropagation();
    split(direction);
  }, true);
}

// モードの切り替え(既定は ⌘P)は、フォーカスがエディタの外(モードのタブなど)にあっても効かせる。
// ブラウザの印刷より先に受け取り、エディタのキー処理と二重に切り替えないよう伝播を止める。
window.addEventListener("keydown", event => {
  if (event.isComposing || shortcutsBlocked(event, modalOpen) || bindings.match(event) !== "toggle-prose") return;
  event.preventDefault();
  event.stopPropagation();
  toggleProse(view());
}, true);

function runEditCommand(command: string, id?: string, arg?: string) {
  const direction = splitIds[command.slice("view:".length)];
  if (command.startsWith("view:") && direction) {
    split(direction);
    return;
  }
  if (command === "view:backdrop") {
    if (!modalOpen()) settings?.toggleBackdrop();
    return;
  }
  if (command === "view:backdrop-next") {
    if (!modalOpen()) settings?.nextBackdrop();
    return;
  }
  if (command === "view:backdrop-prev") {
    if (!modalOpen()) settings?.prevBackdrop();
    return;
  }
  if (command === "view:backdrop-select") {
    if (!modalOpen() && id) settings?.selectBackdrop(id);
    return;
  }
  if (command === "view:backdrop-slideshow") {
    if (!modalOpen()) settings?.toggleSlideshow();
    return;
  }
  if (command === "wallpaper:select") {
    if (id) settings?.selectBackdropInSettings(id);
    return;
  }
  if (command === "wallpaper:remove") {
    if (id) settings?.removeBackdrop(id);
    return;
  }
  if (command.startsWith("view:")) {
    layoutApi?.toggleView(command.slice("view:".length));
    return;
  }
  if (command === "open-file") {
    void externalDocs?.openPicker();
    return;
  }
  if (command === "save-as-file") {
    const activeDoc = workspace.activeGroup().doc;
    if (!modalOpen() && externalDocs?.has(activeDoc)) void externalDocs.saveAs(activeDoc);
    return;
  }
  if (command === "save-notes") {
    const activeDoc = workspace.activeGroup().doc;
    if (externalDocs?.has(activeDoc)) {
      if (!modalOpen()) void externalDocs.save(activeDoc);
      return;
    }
  }
  if (command === "reveal-note") {
    const target = id ?? workspace.activeGroup().doc;
    if (externalDocs?.has(target)) {
      if (!modalOpen()) void externalDocs.reveal(target);
      return;
    }
  }
  if (library?.command(command, id, arg)) return;
  if (command.startsWith("copy-body:")) {
    if (!modalOpen()) void copyBody(command.slice("copy-body:".length));
    return;
  }
  if (command === "settings") {
    if (!modalOpen()) settings!.open(arg);
    return;
  }
  if (command.startsWith("heading:")) {
    if (!modalOpen() && id !== undefined) outlineView?.run(command.slice("heading:".length), Number(id));
    return;
  }
  if (command.startsWith("outline:")) {
    const action = actions[command.slice("outline:".length)];
    if (action && !modalOpen()) {
      view().focus();
      action(view());
    }
    return;
  }
  if (command !== "undo" && command !== "redo") return;
  // ダイアログや一覧の名前入力では、テキストの取り消し・やり直しにする。
  const field = document.activeElement;
  if (modalOpen() || (field instanceof HTMLInputElement && !field.classList.contains("find-input"))) {
    document.execCommand(command);
    return;
  }
  if (library?.history(command)) return;
  view().focus();
  (command === "undo" ? workspace.undo : workspace.redo)(view());
}
desktop?.onEditCommand(runEditCommand);

// 設定で割り当てを変えられる、メニューと検索のコマンド。フォーカスがエディタの外にあっても効かせる。
// 取り消し・やり直しは、エディタが履歴を持たないので文書の正本で行い、同じ文書を開いているペインすべてに反映する。
const menuCommandIds = new Set(["settings", "new-note", "open-file", "save-notes", "close-tab", "undo", "redo"]);
const searchRuns: Record<string, Command> = {
  find: openSearchPanel, replace: openReplace, "find-next": findNext, "find-prev": findPrevious, "replace-all": replaceAll,
};
window.addEventListener("keydown", event => {
  if (shortcutsBlocked(event, modalOpen)) return;
  const id = bindings.match(event);
  if (!id) return;
  const tab = /^tab-(\d)$/.exec(id);
  if (tab) {
    // 一覧の名前の変更など、エディタ外の入力欄では奪わない(フォーカスが外れると入力が確定してしまう)。
    if (inFieldOutsideEditor(event.target as Element | null)) return;
    // 選べるタブがないときはキーを奪わない。
    if (!workspace.selectTab(Number(tab[1]))) return;
  } else if (menuCommandIds.has(id)) {
    runEditCommand(id);
  } else if (searchRuns[id]) {
    searchRuns[id]!(view());
  } else return;
  event.preventDefault();
  event.stopPropagation();
}, true);

// 本文全体を、Markdown か Scrapbox の記法でクリップボードへ写す。
async function copyBody(kind: string) {
  const { state } = view();
  const rows = readRows(state, 1, state.doc.lines + 1);
  try {
    await navigator.clipboard.writeText(kind === "scrapbox" ? toScrapbox(rows) : toMarkdown(rows));
    return "コピーしました";
  } catch {
    return "コピーできませんでした";
  }
}
