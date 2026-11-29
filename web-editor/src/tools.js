// サイドバーの道具(文書一覧・アウトライン)を、左・右・下のどこへでも移せるようにする。
const storageKey = "poem-tool-layout";
const sideLabels = { left: "左サイドバー", right: "右サイドバー", bottom: "下部パネル" };
const tools = {
  library: { selector: ".desktop-notes", label: "文書", home: "left" },
  outline: { selector: ".outline-panel", label: "アウトライン", home: "right" },
};

function readPlacement() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(storageKey)) ?? {}; } catch {}
  return Object.fromEntries(Object.entries(tools).map(([name, tool]) => [name, saved[name] in sideLabels ? saved[name] : tool.home]));
}

export function installTools(panels) {
  const hosts = {
    left: document.querySelector(".desktop-sidebar"),
    right: document.querySelector(".desktop-right-sidebar"),
    bottom: document.querySelector(".desktop-bottom-panel"),
  };
  const placement = readPlacement();
  const menu = document.createElement("div");
  menu.className = "tool-menu";
  menu.setAttribute("role", "menu");
  menu.hidden = true;
  document.body.append(menu);
  let menuTool = null;
  let menuButton = null;

  function place(name, side) {
    const element = document.querySelector(tools[name].selector);
    const host = hosts[side];
    const anchor = host.querySelector(side === "left" ? ":scope > .desktop-sidebar-actions" : ":scope > .desktop-sidebar-resizer");
    host.insertBefore(element, anchor);
    element.classList.add("desktop-tool");
    element.dataset.panel = side;
    placement[name] = side;
  }

  function move(name, side) {
    const from = placement[name];
    if (from === side) return;
    place(name, side);
    localStorage.setItem(storageKey, JSON.stringify(placement));
    panels.setOpen(side, true);
    // 道具がなくなった右・下のパネルは閉じる。左は文書名の表示や設定が残るので閉じない。
    if (from !== "left" && !hosts[from].querySelector(".desktop-tool")) panels.setOpen(from, false);
  }

  function closeMenu() {
    menu.hidden = true;
    menuButton?.setAttribute("aria-expanded", "false");
    menuTool = null;
    menuButton = null;
  }

  function openMenu(name, button) {
    closeMenu();
    menuTool = name;
    menuButton = button;
    button.setAttribute("aria-expanded", "true");
    menu.replaceChildren(...Object.entries(sideLabels).map(([side, label]) => {
      const item = document.createElement("button");
      item.type = "button";
      item.setAttribute("role", "menuitemradio");
      item.setAttribute("aria-checked", String(placement[name] === side));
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
    menu.querySelector('[aria-checked="true"]')?.focus();
  }

  for (const [name, tool] of Object.entries(tools)) {
    place(name, placement[name]);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "tool-move";
    button.title = `「${tool.label}」の場所を変更`;
    button.setAttribute("aria-label", `「${tool.label}」の場所を変更`);
    button.setAttribute("aria-haspopup", "menu");
    button.setAttribute("aria-expanded", "false");
    button.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg>';
    button.addEventListener("click", () => (menuTool === name ? closeMenu() : openMenu(name, button)));
    document.querySelector(tool.selector).querySelector("header").append(button);
  }

  document.addEventListener("pointerdown", event => {
    if (!menu.hidden && !menu.contains(event.target) && !event.target.closest?.(".tool-move")) closeMenu();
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
      const items = [...menu.children];
      const at = items.indexOf(document.activeElement);
      items[(at + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length].focus();
    }
  }, true);
}
