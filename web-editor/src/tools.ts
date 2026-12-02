// サイドバーの道具(文書一覧・アウトライン)を、左・右・下のどこへでも移せるようにする。
// 同じパネルに2つ置いたときは、境目をドラッグして比率を変え、それぞれ折りたためる。
type Side = "left" | "right" | "bottom";
type ToolName = "library" | "outline" | "notation";
interface Layout {
  left?: unknown; right?: unknown; bottom?: unknown;
  splits: Record<Side, number>;
  collapsed: Record<ToolName, boolean>;
}
interface Panels { setOpen(side: Side, open: boolean): void }

const storageKey = "poem-tool-layout";
const sideLabels: Record<Side, string> = { left: "左サイドバー", right: "右サイドバー", bottom: "下部パネル" };
const tools: Record<ToolName, { selector: string; label: string; home: Side }> = {
  library: { selector: ".desktop-notes", label: "文書", home: "left" },
  outline: { selector: ".outline-panel", label: "アウトライン", home: "right" },
  notation: { selector: ".notation-panel", label: "校正", home: "bottom" },
};
const [minRatio, maxRatio] = [0.15, 0.85];
const clampRatio = (ratio: number) => Math.min(maxRatio, Math.max(minRatio, ratio));

const toolNames = Object.keys(tools) as ToolName[];
const sides = Object.keys(sideLabels) as Side[];

function readSaved() {
  let saved: any = {};
  try { saved = JSON.parse(localStorage.getItem(storageKey) ?? "null") ?? {}; } catch {}
  const side = (name: ToolName): Side => saved[name] in sideLabels ? saved[name] : tools[name].home;
  return {
    ...Object.fromEntries(toolNames.map(name => [name, side(name)])) as Record<ToolName, Side>,
    splits: Object.fromEntries(sides.map(key => [key, clampRatio(Number(saved.splits?.[key]) || 0.5)])) as Record<Side, number>,
    collapsed: Object.fromEntries(toolNames.map(name => [name, saved.collapsed?.[name] === true])) as Record<ToolName, boolean>,
  };
}

const chevron = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
const dots = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg>';

export function installTools(panels: Panels) {
  const hosts: Record<Side, HTMLElement> = {
    left: document.querySelector<HTMLElement>(".desktop-sidebar")!,
    right: document.querySelector<HTMLElement>(".desktop-right-sidebar")!,
    bottom: document.querySelector<HTMLElement>(".desktop-bottom-panel")!,
  };
  const state = readSaved();
  const elements = Object.fromEntries(toolNames.map(name => [name, document.querySelector<HTMLElement>(tools[name].selector)!])) as Record<ToolName, HTMLElement>;
  const menu = document.createElement("div");
  menu.className = "tool-menu list-view";
  menu.setAttribute("role", "menu");
  menu.hidden = true;
  document.body.append(menu);
  let menuTool: ToolName | null = null;
  let menuButton: HTMLElement | null = null;

  const save = () => localStorage.setItem(storageKey, JSON.stringify(state));
  const toolsIn = (side: Side) => ([...hosts[side].children] as HTMLElement[]).filter(child => child.classList.contains("desktop-tool"));

  // 各パネルの並びを整える。2つあるときだけ境目と折りたたみボタンを出す。
  function arrange() {
    for (const side of sides) {
      const host = hosts[side];
      host.querySelector(":scope > .tool-splitter")?.remove();
      const inside = toolsIn(side);
      const shared = inside.length === 2;
      for (const element of inside) {
        element.classList.toggle("shared", shared);
        element.classList.toggle("collapsed", shared && state.collapsed[toolName(element)!]);
        element.style.flexGrow = "";
        element.style.flexBasis = "";
      }
      if (!shared) continue;
      const [first, second] = inside as [HTMLElement, HTMLElement];
      const open = inside.map(element => !element.classList.contains("collapsed"));
      if (open[0] && open[1]) {
        first.style.flexGrow = String(state.splits[side]);
        second.style.flexGrow = String(1 - state.splits[side]);
        first.style.flexBasis = second.style.flexBasis = "0";
        first.after(createSplitter(side, first, second));
      } else if (!open[0] && !open[1]) {
        // どちらも折りたたんだときは、並びだけ保つ。
      } else {
        // 開いている側が残りの場所をすべて使う。
        (open[0] ? first : second).style.flexGrow = "1";
        (open[0] ? first : second).style.flexBasis = "0";
      }
    }
  }

  const toolName = (element: HTMLElement) => toolNames.find(name => elements[name] === element);

  function createSplitter(side: Side, first: HTMLElement, second: HTMLElement) {
    const vertical = side === "bottom"; // 下部パネルでは道具が横に並ぶ。境目は縦線になる。
    const splitter = document.createElement("div");
    splitter.className = "tool-splitter";
    splitter.setAttribute("role", "separator");
    splitter.setAttribute("aria-orientation", vertical ? "vertical" : "horizontal");
    splitter.setAttribute("aria-label", "表示の境目");
    splitter.tabIndex = 0;
    splitter.title = "ドラッグで比率を変更（ダブルクリックで半分ずつ）";
    const setRatio = (ratio: number, persist = true) => {
      state.splits[side] = clampRatio(ratio);
      first.style.flexGrow = String(state.splits[side]);
      second.style.flexGrow = String(1 - state.splits[side]);
      if (persist) save();
    };
    // ドラッグ中は、開始時に測った寸法を使い、描画フレームごとに1回だけ反映する。
    // 動かしている間は寸法を読み直さず、レイアウトの再計算を強制しない。
    let geometry: { start: number; total: number; gap: number } | null = null;
    let frame = 0;
    let pending = 0;
    splitter.addEventListener("pointerdown", event => {
      event.preventDefault();
      const a = first.getBoundingClientRect(), b = second.getBoundingClientRect();
      const gap = vertical ? splitter.offsetWidth : splitter.offsetHeight;
      geometry = {
        start: vertical ? a.left : a.top,
        total: (vertical ? b.right - a.left : b.bottom - a.top) - gap,
        gap,
      };
      splitter.setPointerCapture(event.pointerId);
      splitter.classList.add("dragging");
    });
    splitter.addEventListener("pointermove", event => {
      if (!geometry || !splitter.hasPointerCapture(event.pointerId)) return;
      pending = ((vertical ? event.clientX : event.clientY) - geometry.start - geometry.gap / 2) / geometry.total;
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; setRatio(pending, false); });
    });
    const release = () => {
      if (!geometry) return;
      cancelAnimationFrame(frame);
      if (frame) setRatio(pending, false);
      frame = 0;
      geometry = null;
      splitter.classList.remove("dragging");
      save();
    };
    splitter.addEventListener("pointerup", release);
    splitter.addEventListener("pointercancel", release);
    splitter.addEventListener("lostpointercapture", release);
    splitter.addEventListener("dblclick", () => setRatio(0.5));
    splitter.addEventListener("keydown", event => {
      const step = ({ [vertical ? "ArrowLeft" : "ArrowUp"]: -0.05, [vertical ? "ArrowRight" : "ArrowDown"]: 0.05 } as Record<string, number>)[event.key];
      if (!step) return;
      event.preventDefault();
      setRatio(state.splits[side] + step);
    });
    return splitter;
  }

  function place(name: ToolName, side: Side) {
    const element = elements[name];
    const host = hosts[side];
    const anchor = host.querySelector(":scope > .desktop-sidebar-resizer");
    host.insertBefore(element, anchor);
    element.classList.add("desktop-tool");
    element.dataset.panel = side;
    state[name] = side;
  }

  function move(name: ToolName, side: Side) {
    const from = state[name];
    if (from === side) return;
    place(name, side);
    arrange();
    save();
    panels.setOpen(side, true);
    // 道具がなくなった右・下のパネルは閉じる。左は文書名の表示や設定が残るので閉じない。
    if (from !== "left" && !toolsIn(from).length) panels.setOpen(from, false);
  }

  function closeMenu() {
    menu.hidden = true;
    menuButton?.setAttribute("aria-expanded", "false");
    menuTool = null;
    menuButton = null;
  }

  function openMenu(name: ToolName, button: HTMLElement) {
    closeMenu();
    menuTool = name;
    menuButton = button;
    button.setAttribute("aria-expanded", "true");
    menu.replaceChildren(...(Object.entries(sideLabels) as [Side, string][]).map(([side, label]) => {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "list-row";
      item.setAttribute("role", "menuitemradio");
      item.setAttribute("aria-checked", String(state[name] === side));
      item.textContent = label;
      item.addEventListener("click", () => {
        move(name, side);
        closeMenu();
      });
      return item;
    }));
    menu.hidden = false;
    const box = button.getBoundingClientRect();
    const width = menu.offsetWidth;
    menu.style.left = Math.max(8, Math.min(innerWidth - width - 8, box.right - width)) + "px";
    const below = box.bottom + 4;
    menu.style.top = (below + menu.offsetHeight > innerHeight ? Math.max(8, box.top - 4 - menu.offsetHeight) : below) + "px";
    menu.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
  }

  for (const name of toolNames) {
    const tool = tools[name];
    place(name, state[name]);
    const header = elements[name].querySelector("header")!;

    const collapse = document.createElement("button");
    collapse.type = "button";
    collapse.className = "tool-collapse panel-header-button bar-button";
    collapse.title = `「${tool.label}」を折りたたむ・開く`;
    collapse.setAttribute("aria-label", `「${tool.label}」を折りたたむ・開く`);
    collapse.innerHTML = chevron;
    collapse.addEventListener("click", () => {
      state.collapsed[name] = !state.collapsed[name];
      collapse.setAttribute("aria-expanded", String(!state.collapsed[name]));
      arrange();
      save();
    });
    collapse.setAttribute("aria-expanded", String(!state.collapsed[name]));

    const button = document.createElement("button");
    button.type = "button";
    button.className = "tool-move panel-header-button bar-button";
    button.title = `「${tool.label}」の場所を変更`;
    button.setAttribute("aria-label", `「${tool.label}」の場所を変更`);
    button.setAttribute("aria-haspopup", "menu");
    button.setAttribute("aria-expanded", "false");
    button.innerHTML = dots;
    button.addEventListener("click", () => (menuTool === name ? closeMenu() : openMenu(name, button)));
    header.append(collapse, button);
  }
  arrange();

  document.addEventListener("pointerdown", event => {
    if (!menu.hidden && !menu.contains(event.target as Node) && !(event.target as Element).closest?.(".tool-move")) closeMenu();
  }, true);
  document.addEventListener("keydown", event => {
    if (menu.hidden) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      menuButton?.focus();
      closeMenu();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const items = [...menu.children] as HTMLElement[];
      const at = items.indexOf(document.activeElement as HTMLElement);
      items[(at + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]!.focus();
    }
  }, true);
}
