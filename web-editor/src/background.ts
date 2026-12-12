import type { Bridge } from "./panel-bridge.ts";
import type { WindowViewState } from "./window-view.ts";

const storageKey = "poem-background";

export function installBackground(panel: Bridge<WindowViewState>) {
  const root = document.documentElement;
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
    panel.sync({ transparencyText: `${transparency}%`, transparency });
  }
  function commit() {
    apply();
    try {
      localStorage.setItem(storageKey, JSON.stringify({ transparency, fade: { easing, duration } }));
      panel.sync({ backgroundStatus: "", backgroundStatusHidden: true });
    } catch {
      panel.sync({ backgroundStatus: "設定を保存できませんでした。この起動中だけ有効です。", backgroundStatusHidden: false });
    }
  }
  apply();
  return {
    setTransparency(value: number) { transparency = value; commit(); },
  };
}

export type BackgroundSettings = ReturnType<typeof installBackground>;
