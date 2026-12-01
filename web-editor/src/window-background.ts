import { $ } from "./dom.ts";
import type { PoemDesktop } from "./types.ts";

const storageKey = "poem-window-background";

export function installWindowBackground(dialog: HTMLDialogElement, desktop: PoemDesktop) {
  const root = document.documentElement;
  const toggle = $<HTMLInputElement>("[data-window-transparent]", dialog);
  const slider = $<HTMLInputElement>("[data-window-transparency]", dialog);
  const output = $<HTMLOutputElement>("[data-window-transparency-value]", dialog);
  const status = $("[data-window-background-status]", dialog);
  let enabled = false;
  let transparency = 20;
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? "null");
    enabled = saved?.enabled === true;
    if (typeof saved?.transparency === "number" && Number.isFinite(saved.transparency)) {
      transparency = Math.max(0, Math.min(100, saved.transparency));
    }
  } catch { /* 保存内容が壊れている場合は既定値を使う。 */ }

  function apply() {
    root.toggleAttribute("data-window-transparent", enabled);
    root.style.setProperty("--window-background-opacity", `${100 - transparency}%`);
    toggle.checked = enabled;
    slider.value = String(transparency);
    slider.disabled = !enabled;
    output.value = `${transparency}%`;
    desktop.setWindowTransparency?.(enabled);
  }
  function commit() {
    apply();
    try {
      localStorage.setItem(storageKey, JSON.stringify({ enabled, transparency }));
      status.hidden = true;
    } catch {
      status.textContent = "設定を保存できませんでした。この起動中だけ有効です。";
      status.hidden = false;
    }
  }
  toggle.addEventListener("change", () => { enabled = toggle.checked; commit(); });
  slider.addEventListener("input", () => { transparency = slider.valueAsNumber; commit(); });
  apply();
  return {
    enable() {
      if (enabled) return;
      enabled = true;
      commit();
    },
  };
}
