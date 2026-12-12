import { defaultKeymap, simplifySelection, temporarilySetTabFocusMode } from "@codemirror/commands";
import { EditorState, Prec } from "@codemirror/state";
import type { Extension } from "@codemirror/state";
import { drawSelection, EditorView, keymap, scrollPastEnd } from "@codemirror/view";
import { $, $$ } from "./dom.ts";
import type { Mark, NoteMode, Row } from "./note.ts";
import { copiedRows, forgetCopy, pasteRich, rememberCopy, toHtml } from "./clipboard.ts";
import { searchExtension, searchKeymap } from "./search.ts";
import { handleLinkClick, noteDecorations } from "./decorations.ts";
import { blankNote } from "./note-file.ts";
import { format, linkAddress, linkContext, markActive, rubyContext, saveLink, saveRuby, serializeRange } from "./inline.ts";
import { modeOf, note, readRows } from "./note.ts";
import {
  arrange, backspace, cycleKind, enter, indent, insertCode, insertLineBelow,
  activeBlock, activeHeading, activeList, selectAllMatches, setHeading, stepLine, stepWord, toggleBlock, toggleHeading, toggleList,
} from "./outline.ts";
import { notationCheck } from "./notation.ts";
import "./style.css";
import "./desktop.css";
import "./list.css";
import "./dialog.css";
import { bindDialog } from "./dialog.ts";
import { installEditorSettings } from "./settings.ts";
import { installLibrary } from "./library.ts";
import { wordMouseSelection } from "./words.ts";
import { installOutlineView } from "./outline-view.ts";
import { acceleratorFor, createBindings, formatKey, isMac } from "./keybindings.ts";
import { installTools } from "./tools.ts";
import { toMarkdown, toScrapbox } from "./export-text.ts";
import { inFieldOutsideEditor, modalOpen, shortcutsBlocked, tabDigit } from "./shortcuts.ts";
import type { PoemDesktop } from "./types.ts";
import { activeEditor } from "./active-editor.ts";
import type { Group, SplitDirection } from "./workspace.ts";
import { createWorkspace, emptyDoc } from "./workspace.ts";
import type { PanelLayout } from "./panel-layout.ts";
import { clampSize, editorMinHeight, editorMinWidth, fitSize, parseLayout } from "./panel-layout.ts";
import { shapeDefaultsCss } from "./theme.ts";
import { radioMenu } from "./radio-menu.ts";
import "./ui.css";

// デスクトップモックを使わないブラウザ表示にも、同じ形状の既定値を適用する。
const uiDefaults = document.createElement("style");
uiDefaults.textContent = shapeDefaultsCss();
document.head.append(uiDefaults);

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
  /** このパネルに使ってよい大きさの上限(エディタの最小サイズを残した残り)。 */
  room(): number;
}
type Command = (view: EditorView) => boolean;

if (import.meta.env.DEV) (await import("./dev-desktop.ts")).installDevDesktop();

const desktop = window.poemDesktop;
const bindings = createBindings();
// OSのアウトラインメニューに、現在のショートカットを表示させる。
const outlineIds = ["indent", "outdent", "move-up", "move-down", "duplicate", "kind", "line", "grow", "all-matches"];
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
  // 保存する値は min〜max に収める。表示する値は、さらにウィンドウ内にエディタの最小サイズを残す(room)。
  const clamp = (side: SideSpec, size: number) => clampSize(side.min, side.max, size);
  const fit = (side: SideSpec, size: number) => fitSize(side.min, side.max, size, side.room());
  // 開いている他方のパネルが占める幅(実測)。閉じていれば 0。
  const shownWidth = (side: SideSpec) => root.dataset[side.open] === "true" ? side.measure(side.aside.getBoundingClientRect()) : 0;
  const sides: Record<Side, SideSpec> = {
    left: { aside: sidebar, toggle: ".sidebar-toggle:not([data-side])", min: 160, max: 480, open: "sidebarOpen", openDefault: true, variable: "--sidebar-width", width: "width", edge: (event: PointerEvent) => event.clientX, sign: 1, keys: ["ArrowLeft", "ArrowRight"], measure: (box: DOMRect) => box.width, room: () => innerWidth - editorMinWidth - shownWidth(sides.right) },
    right: { aside: $(".desktop-right-sidebar"), toggle: '.sidebar-toggle[data-side="right"]', min: 160, max: 480, open: "rightOpen", openDefault: false, variable: "--right-sidebar-width", width: "rightWidth", edge: (event: PointerEvent) => innerWidth - event.clientX, sign: -1, keys: ["ArrowLeft", "ArrowRight"], measure: (box: DOMRect) => box.width, room: () => innerWidth - editorMinWidth - shownWidth(sides.left) },
    bottom: { aside: $(".desktop-bottom-panel"), toggle: '.sidebar-toggle[data-side="bottom"]', min: 80, max: 520, open: "bottomOpen", openDefault: false, variable: "--bottom-panel-height", width: "bottomHeight", edge: (event: PointerEvent) => innerHeight - event.clientY - 32, sign: -1, keys: ["ArrowUp", "ArrowDown"], measure: (box: DOMRect) => box.height, room: () => innerHeight - 32 - editorMinHeight },
  };
  const layout: PanelLayout = parseLayout(localStorage.getItem(key));
  const apply = (persist = true) => {
    for (const side of Object.values(sides)) {
      const open = layout[side.open] ?? side.openDefault;
      root.dataset[side.open] = String(open);
      side.aside.hidden = false;
      $(side.toggle).setAttribute("aria-pressed", String(open));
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
  for (const side of Object.values(sides)) $(side.toggle).addEventListener("click", () => toggle(side));
  const toggles: Record<string, SideSpec> = { "sidebar-left": sides.left, "sidebar-right": sides.right, "bottom-panel": sides.bottom };
  function updateToggleTitles() {
    for (const [id, side] of Object.entries(toggles)) {
      const button = $(side.toggle);
      const label = button.getAttribute("aria-label")!;
      const key = bindings.keys(id)[0];
      button.title = key ? `${label}（${formatKey(key)}）` : label;
    }
  }
  updateToggleTitles();
  bindings.subscribe(updateToggleTitles);
  window.addEventListener("keydown", event => {
    if (shortcutsBlocked(event)) return;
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
    resizer.addEventListener("lostpointercapture", release);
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
    isOpen: (name: Side) => layout[sides[name].open] ?? sides[name].openDefault,
    setOpen(name: Side, open: boolean) {
      layout[sides[name].open] = open;
      apply();
    },
  };
}

const position = $("#position");
const lineCount = $("#line-count");
const dialog = $<HTMLDialogElement>("#link-dialog");
const linkLabel = $<HTMLInputElement>("#link-label");
const addressInput = $<HTMLInputElement>("#link-address");
const linkRemove = $("#link-remove");
const formatNumber = new Intl.NumberFormat("ja");
interface Context { from: number; to: number; doc: EditorState["doc"]; view: EditorView }
let activeLink: (ReturnType<typeof linkContext> & Context) | undefined;
const linkSurface = bindDialog(dialog, { initialFocus: () => addressInput, restoreFocus: () => (activeLink?.view ?? view()).focus() });
let outlineView: ReturnType<typeof installOutlineView> | null | undefined;
let library: ReturnType<typeof installLibrary> | undefined;

// 状況表示の「アウトラインモード」のトグル。押していないときが文章モード(新しいメモの既定)。操作中のペインの文書を切り替える。
const outlineToggle = $<HTMLButtonElement>("[data-toggle-outline]");
outlineToggle.hidden = !desktop;
outlineToggle.addEventListener("mousedown", event => event.preventDefault());
outlineToggle.addEventListener("click", () => { toggleProse(view()); });
function updateOutlineToggleTitle() {
  const key = bindings.keys("toggle-prose")[0];
  outlineToggle.title = key ? `アウトラインモード（${formatKey(key)}）` : "アウトラインモード";
}

function updateStatus(view: EditorView) {
  const pressed = String(modeOf(view.state) === "outline");
  if (outlineToggle.getAttribute("aria-pressed") !== pressed) outlineToggle.setAttribute("aria-pressed", pressed);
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

// デスクトップ版では、文字装飾バーをペインごとに置く(ペインの文書にくっつける)。
const paneToolbars = new WeakMap<EditorView, HTMLButtonElement[]>();
const formatTemplate = $(".desktop-format");
const blockTemplate = $(".block-tools");
const headingTemplate = $(".heading-tools");
const paneHeadingMenus = new WeakMap<EditorView, HTMLButtonElement>();
// 段落の種類。見出しの段階(0 は本文)と、その表示名。
const headingChoices = [{ value: 0, label: "本文" }, { value: 1, label: "見出し1" }, { value: 2, label: "見出し2" }, { value: 3, label: "見出し3" }];
function createPaneToolbar(group: Group) {
  const bar = document.createElement("div");
  bar.className = "pane-toolbar";
  const format = formatTemplate.cloneNode(true) as HTMLElement;
  format.hidden = false;
  // 行全体に効く道具(リスト・引用・コード)と、段落の種類(見出し)。
  const blocks = blockTemplate.cloneNode(true) as HTMLElement;
  blocks.hidden = false;
  const headings = headingTemplate.cloneNode(true) as HTMLElement;
  headings.hidden = false;
  // 段落の種類・文字装飾・行の道具の順に、中央へ置く。
  const main = document.createElement("div");
  main.className = "pane-toolbar-main";
  main.append(headings, format, blocks);
  bar.append(main);
  // 段落の種類は、道具の場所の変更と同じ、バーのボタンから開くメニューで選ぶ。
  const headingMenu = $<HTMLButtonElement>(".heading-menu", headings);
  headingMenu.addEventListener("click", () => {
    radioMenu().toggle(headingMenu, {
      items: headingChoices,
      current: activeHeading(group.view.state),
      align: "start",
      select(level) {
        setHeading(group.view, level);
        group.view.focus();
      },
    });
  });
  bar.addEventListener("mousedown", event => {
    if ((event.target as Element).closest("button[data-action]")) event.preventDefault();
  });
  bar.addEventListener("click", event => {
    const button = (event.target as Element).closest<HTMLElement>("button[data-action]");
    if (!button) return;
    group.view.focus();
    actions[button.dataset.action!]!(group.view);
  });
  paneToolbars.set(group.view, $$<HTMLButtonElement>("button[data-action]", bar));
  paneHeadingMenus.set(group.view, headingMenu);
  return bar;
}

// 段落の種類のボタンに、選んでいる行の種類を反映する。
function updateHeadingMenu(view: EditorView) {
  const headingMenu = paneHeadingMenus.get(view);
  if (headingMenu) {
    // タイトルの行だけを選んでいるときは、段落の種類を選べない。種類が混ざっているときは「—」を出す。
    const onTitle = view.state.doc.lineAt(view.state.selection.main.to).number === 1;
    const level = onTitle ? 0 : activeHeading(view.state);
    const label = headingChoices.find(choice => choice.value === level)?.label ?? "—";
    const text = headingMenu.firstElementChild!;
    if (text.textContent !== label) {
      text.textContent = label;
      headingMenu.setAttribute("aria-label", `段落の種類：${label}`);
    }
    if (headingMenu.disabled !== onTitle) headingMenu.disabled = onTitle;
  }
}

// 文字装飾とブロックの適用状態をツールバーのボタンに反映する。
function updateToolbar(view: EditorView) {
  updateHeadingMenu(view);
  const { state } = view;
  const buttons = paneToolbars.get(view) ?? (view === activeEditor() ? toolbarButtons : []);
  if (!buttons.length) return;
  const block = activeBlock(state);
  const listState = activeList(state);
  const active: Record<string, boolean> = {};
  for (const button of buttons) {
    const action = button.dataset.action!;
    if (!(action in active)) {
      active[action] = action in toolbarMarks
        ? action === "link" ? Boolean(linkContext(view)?.address) : markActive(state, toolbarMarks[action]!)
        : action === "bullet-list" || action === "numbered-list" ? listState === action.replace("-list", "")
        : block === action;
    }
    const pressed = String(active[action]);
    if (button.getAttribute("aria-pressed") !== pressed) button.setAttribute("aria-pressed", pressed);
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

const rubyDialog = $<HTMLDialogElement>("#ruby-dialog");
const rubyReading = $<HTMLInputElement>("#ruby-reading");
const rubyRemove = $("#ruby-remove");
let activeRuby: (NonNullable<ReturnType<typeof rubyContext>> & { doc: EditorState["doc"]; view: EditorView }) | undefined;
const rubySurface = bindDialog(rubyDialog, { initialFocus: () => rubyReading, restoreFocus: () => (activeRuby?.view ?? view()).focus() });

function editRuby(view: EditorView) {
  const context = rubyContext(view);
  if (!context || rubyDialog.open || dialog.open) return true;
  activeRuby = { ...context, doc: view.state.doc, view };
  $("#ruby-base").textContent = `対象: ${context.base}`;
  rubyReading.value = context.reading;
  rubyRemove.hidden = !context.reading;
  $("#ruby-title").textContent = context.reading ? "ルビを編集" : "ルビを追加";
  $("#ruby-save").textContent = context.reading ? "保存" : "追加";
  rubySurface.show();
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
  activeLink = { ...context, doc: view.state.doc, view };
  linkLabel.value = context.label;
  addressInput.value = context.address;
  linkRemove.hidden = !context.address;
  $("#link-title").textContent = context.address ? "リンクを編集" : "リンクを追加";
  $("#link-save").textContent = context.address ? "保存" : "追加";
  linkSurface.show();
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
  { key: "Mod-Enter", run: insertLineBelow },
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

// エディタは履歴を持たない。取り消し・やり直しは文書の正本で行い、同じ文書を開いているペインすべてに反映する。
const historyKeys = [
  { key: "Mod-z", run: (view: EditorView) => workspace.undo(view), preventDefault: true },
  { key: "Mod-y", run: (view: EditorView) => workspace.redo(view), preventDefault: true },
  { key: "Mod-Shift-z", run: (view: EditorView) => workspace.redo(view), preventDefault: true },
];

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
  keymap.of([...defaultKeymap, ...historyKeys]),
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
      return pasteRich(event, view);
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
  root: $("#editor"),
  ...(desktop ? {
    toolbar: createPaneToolbar,
  } : {}),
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
const view = () => workspace.activeView();
workspace.show(workspace.activeGroup(), "draft");
outlineView = desktop ? installOutlineView(view) : null;
updateStatus(view());
updateOutlineToggleTitle();
bindings.subscribe(updateOutlineToggleTitle);

// 本文の変更は文書ごとに1回だけ届く(同じ文書を複数のペインで開いていても)。
workspace.onModelChange((id, state, tr) => {
  if (library) {
    const before = tr.startState.field(note), current = state.field(note);
    if (tr.docChanged || before.rows !== current.rows || before.inline !== current.inline || modeOf(tr.startState) !== modeOf(state)) library.changed(id, state);
  }
});

// 操作中のペイン、またはそのペインで表示する文書が変わったとき。
workspace.onActive(() => {
  const current = view();
  const doc = workspace.activeGroup().doc;
  // 文書を開いていないとき(空の状態)は、文字装飾バーを出さない。
  document.documentElement.dataset.noDocument = String(doc === emptyDoc);
  updateStatus(current);
  scheduleToolbar(current);
  outlineView?.refresh();
});

const settings = desktop ? installEditorSettings(workspace, desktop, bindings, {
  onBackdropChange: active => layoutApi?.setBackdropChecked(active),
}) : null;
document.querySelector("[data-open-settings]")?.addEventListener("click", () => settings?.open());
if (desktop?.notes) {
  library = installLibrary({
    desktop: desktop as PoemDesktop & Required<Pick<PoemDesktop, "notes">>, workspace,
    seeds: async () => import.meta.env.DEV ? (await import("./sample.ts")).sampleNotes() : [blankNote],
  });
}

function split(direction: SplitDirection) {
  if (modalOpen()) return;
  workspace.split(direction);
}

// 分割のキーは、フォーカスがエディタの外(一覧など)にあっても効かせる。
if (desktop) {
  window.addEventListener("keydown", event => {
    if (shortcutsBlocked(event)) return;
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
  if (event.isComposing || shortcutsBlocked(event) || bindings.match(event) !== "toggle-prose") return;
  event.preventDefault();
  event.stopPropagation();
  toggleProse(view());
}, true);

// ⌘+数字(Mac 以外は Ctrl+数字)で、操作中のペインのタブを選ぶ。⌘0 は右端のタブ。
// 設定でこのキーをほかの操作に割り当てていれば、そちらを優先する。
if (desktop) {
  window.addEventListener("keydown", event => {
    if (shortcutsBlocked(event)) return;
    const digit = tabDigit(event, isMac());
    if (digit === undefined || bindings.match(event)) return;
    // 一覧の名前の変更など、エディタ外の入力欄では奪わない(フォーカスが外れると入力が確定してしまう)。
    if (inFieldOutsideEditor(event.target as Element | null)) return;
    // 選べるタブがないときはキーを奪わない。
    if (!workspace.selectTab(digit)) return;
    event.preventDefault();
    event.stopPropagation();
  }, true);
}

desktop?.onEditCommand((command, id, arg) => {
  const direction = splitIds[command.slice("view:".length)];
  if (command.startsWith("view:") && direction) {
    split(direction);
    return;
  }
  if (command === "view:backdrop") {
    if (!document.querySelector("dialog[open]")) settings?.toggleBackdrop();
    return;
  }
  if (command.startsWith("view:")) {
    layoutApi?.toggleView(command.slice("view:".length));
    return;
  }
  if (library?.command(command, id, arg)) return;
  if (command.startsWith("copy-body:")) {
    if (!document.querySelector("dialog[open]")) void copyBody(command.slice("copy-body:".length));
    return;
  }
  if (command === "settings") {
    if (!dialog.open) settings!.open(arg);
    return;
  }
  if (command.startsWith("outline:")) {
    const action = actions[command.slice("outline:".length)];
    if (action && !document.querySelector("dialog[open]")) {
      view().focus();
      action(view());
    }
    return;
  }
  if (command !== "undo" && command !== "redo") return;
  // ダイアログや一覧の名前入力では、テキストの取り消し・やり直しにする。
  const field = document.activeElement;
  if (document.querySelector("dialog[open]") || (field instanceof HTMLInputElement && !field.closest(".cm-editor"))) {
    document.execCommand(command);
    return;
  }
  if (library?.history(command)) return;
  view().focus();
  (command === "undo" ? workspace.undo : workspace.redo)(view());
});

function openInternal(title: string | null) {
  if (title !== null) library?.openTitle(title);
}

const editorActions = $(".editor-actions");
editorActions.addEventListener("mousedown", event => {
  if ((event.target as Element).closest("button[data-action]")) event.preventDefault();
});
// 本文全体を、Markdown か Scrapbox の記法でクリップボードへ写す。
async function copyBody(kind: string, summary?: HTMLElement) {
  const { state } = view();
  const rows = readRows(state, 1, state.doc.lines + 1);
  if (summary) summary.dataset.label ??= summary.textContent ?? "";
  let message = "コピーしました";
  try {
    await navigator.clipboard.writeText(kind === "scrapbox" ? toScrapbox(rows) : toMarkdown(rows));
  } catch {
    message = "コピーできませんでした";
  }
  if (!summary) return;
  summary.textContent = message;
  setTimeout(() => { summary.textContent = summary.dataset.label ?? ""; }, 1300);
}
editorActions.addEventListener("click", event => {
  const copy = (event.target as Element).closest<HTMLElement>("button[data-copy]");
  if (copy) {
    const menu = copy.closest("details")!;
    menu.open = false;
    void copyBody(copy.dataset.copy!, $("summary", menu));
    return;
  }
  const button = (event.target as Element).closest<HTMLElement>("button[data-action]");
  if (!button) return;
  const menu = button.closest("details");
  if (menu) menu.open = false;
  const action = actions[button.dataset.action!]!;
  view().focus();
  action(view());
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
    linkSurface.showError("有効なリンク先を入力してください。", addressInput);
    return;
  }
  if (activeLink && activeLink.doc === activeLink.view.state.doc) saveLink(activeLink.view, activeLink, linkLabel.value || url.href, url);
  dialog.close();
});
linkRemove.addEventListener("click", () => {
  if (activeLink && activeLink.doc === activeLink.view.state.doc) saveLink(activeLink.view, activeLink, activeLink.label, null);
  dialog.close();
});
$("#ruby-form").addEventListener("submit", event => {
  event.preventDefault();
  if (activeRuby && activeRuby.doc === activeRuby.view.state.doc) saveRuby(activeRuby.view, activeRuby, rubyReading.value.trim());
  rubyDialog.close();
});
rubyRemove.addEventListener("click", () => {
  if (activeRuby && activeRuby.doc === activeRuby.view.state.doc) saveRuby(activeRuby.view, activeRuby, "");
  rubyDialog.close();
});
rubyDialog.addEventListener("close", () => {
  activeRuby = undefined;
});
dialog.addEventListener("close", () => {
  activeLink = undefined;
});
