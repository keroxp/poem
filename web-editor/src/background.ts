import { $ } from "./dom.ts";

const storageKey = "poem-background";

export function installBackground(dialog: HTMLDialogElement) {
  const root = document.documentElement;
  const slider = $<HTMLInputElement>("[data-background-transparency]", dialog);
  const output = $<HTMLOutputElement>("[data-background-transparency-value]", dialog);
  const status = $("[data-background-status]", dialog);
  let transparency = 20;
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? localStorage.getItem("poem-window-background") ?? "null");
    if (typeof saved?.transparency === "number" && Number.isFinite(saved.transparency)) {
      transparency = Math.max(0, Math.min(100, saved.transparency));
    }
  } catch { /* 保存内容が壊れている場合は既定値を使う。 */ }

  function apply() {
    root.style.setProperty("--panel-background-opacity", `${100 - transparency}%`);
    slider.value = String(transparency);
    output.value = `${transparency}%`;
  }
  function commit() {
    apply();
    try {
      localStorage.setItem(storageKey, JSON.stringify({ transparency }));
      status.hidden = true;
    } catch {
      status.textContent = "設定を保存できませんでした。この起動中だけ有効です。";
      status.hidden = false;
    }
  }
  slider.addEventListener("input", () => { transparency = slider.valueAsNumber; commit(); });
  apply();
}
