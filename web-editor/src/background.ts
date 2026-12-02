import { $ } from "./dom.ts";

const storageKey = "poem-background";

export function installBackground(dialog: HTMLDialogElement) {
  const root = document.documentElement;
  const slider = $<HTMLInputElement>("[data-background-transparency]", dialog);
  const output = $<HTMLOutputElement>("[data-background-transparency-value]", dialog);
  const status = $("[data-background-status]", dialog);
  let transparency = 20;
  let easing = "ease";
  let duration = 400;
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? localStorage.getItem("poem-window-background") ?? "null");
    // 旧デバッグ設定は引き継がず、正式な既定値からカスタマイズする。
    const fade = saved?.fade;
    if (typeof fade?.duration === "number" && Number.isFinite(fade.duration)) {
      duration = Math.max(100, Math.min(2000, Math.round(fade.duration / 100) * 100));
    }
    if (fade?.easing === "ease" || fade?.easing === "ease-in-out") easing = fade.easing;
    if (typeof saved?.transparency === "number" && Number.isFinite(saved.transparency)) {
      transparency = Math.max(0, Math.min(100, saved.transparency));
    }
  } catch { /* 保存内容が壊れている場合は既定値を使う。 */ }

  function apply() {
    root.style.setProperty("--panel-background-opacity", `${100 - transparency}%`);
    root.style.setProperty("--backdrop-easing", easing);
    root.style.setProperty("--backdrop-duration", `${duration}ms`);
    slider.value = String(transparency);
    output.value = `${transparency}%`;
  }
  function commit() {
    apply();
    try {
      localStorage.setItem(storageKey, JSON.stringify({ transparency, fade: { easing, duration } }));
      status.hidden = true;
    } catch {
      status.textContent = "設定を保存できませんでした。この起動中だけ有効です。";
      status.hidden = false;
    }
  }
  slider.addEventListener("input", () => { transparency = slider.valueAsNumber; commit(); });
  apply();
}
