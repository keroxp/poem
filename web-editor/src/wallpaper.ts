import type { PoemDesktop } from "./types.ts";
import type { Bridge } from "./panel-bridge.ts";
import { pickFile } from "./pick-file.ts";
import { type WindowViewState, wallpaperControls } from "./window-view.ts";

type WindowPanel = Bridge<WindowViewState>;

const layoutKey = "poem-wallpaper-layout";
const enabledKey = "poem-wallpaper-enabled";

// ブラウザが <img> で描画できる形式。選択ダイアログの絞り込みと、保存前の拡張子の判定に使う。
export const wallpaperExtensions = ["png", "jpg", "jpeg", "gif", "webp", "avif", "bmp"];

export class UnsupportedWallpaperError extends Error {
  constructor(name: string) { super(`Unsupported wallpaper file: ${name}`); this.name = "UnsupportedWallpaperError"; }
}

export function isSupportedWallpaperName(name: string) {
  const dot = name.lastIndexOf(".");
  return dot >= 0 && wallpaperExtensions.includes(name.slice(dot + 1).toLowerCase());
}

// 保存を確定する前に拡張子とブラウザでのデコードを検証し、壊れたファイルや未対応の形式で旧壁紙を失わないようにする。
export async function saveWallpaperFile(file: File, save: (bytes: Uint8Array, type: string) => Promise<string | null>) {
  if (!isSupportedWallpaperName(file.name)) throw new UnsupportedWallpaperError(file.name);
  const url = URL.createObjectURL(file);
  try {
    const image = document.createElement("img");
    image.src = url;
    await image.decode();
    return await save(new Uint8Array(await file.arrayBuffer()), file.type);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function installWallpaper(panel: WindowPanel, desktop: PoemDesktop, onChange: () => void = () => {}) {
  const root = document.documentElement;
  let enabled = true;
  let hasImage = false;
  try { enabled = localStorage.getItem(enabledKey) !== "false"; } catch { /* 初期値を使う。 */ }
  let layout = { fit: "cover", x: 50, y: 50 };
  try {
    const saved = JSON.parse(localStorage.getItem(layoutKey) ?? "null");
    if (saved) layout = {
      fit: saved.fit === "contain" ? "contain" : "cover",
      x: typeof saved.x === "number" && Number.isFinite(saved.x) ? Math.max(0, Math.min(100, saved.x)) : 50,
      y: typeof saved.y === "number" && Number.isFinite(saved.y) ? Math.max(0, Math.min(100, saved.y)) : 50,
    };
  } catch { /* 保存内容が壊れているときは中央・全画面に戻す。 */ }
  // 大きな data URL は CSS の値の上限に触れるため、img として表示する。
  let layer = document.createElement("img");
  layer.className = "wallpaper-layer";
  layer.alt = "";
  layer.setAttribute("aria-hidden", "true");
  layer.hidden = true;
  document.body.prepend(layer);
  let loading = false;
  let previewSrc = "";

  function syncControls() {
    const width = layer.clientWidth, height = layer.clientHeight;
    if (width > 0 && height > 0) root.style.setProperty("--wallpaper-preview-ratio", `${width} / ${height}`);
    const measurable = hasImage && !loading && enabled && layer.complete && layer.naturalWidth > 0 && layer.naturalHeight > 0 && width > 0 && height > 0;
    // contain は余白、cover は切り抜きが生じる方向だけ位置を変えられる。
    const scale = measurable ? Math[layout.fit === "contain" ? "min" : "max"](
      width / layer.naturalWidth, height / layer.naturalHeight) : 0;
    panel.sync({
      ...wallpaperControls({
        loading, hasImage, enabled, measurable,
        movableX: Math.abs(width - layer.naturalWidth * scale) >= 0.5,
        movableY: Math.abs(height - layer.naturalHeight * scale) >= 0.5,
      }),
      previewSrc: hasImage ? previewSrc : "",
      xText: `${layout.x}%`, yText: `${layout.y}%`,
      enabled, fit: layout.fit, x: layout.x, y: layout.y,
      naturalWidth: layer.naturalWidth, naturalHeight: layer.naturalHeight,
    });
  }
  window.addEventListener("resize", syncControls);

  function message(text: string, failed = false) {
    panel.sync({ status: text, statusHidden: !text, failed });
  }
  let visibilityRevision = 0;
  const panels = () => Array.from(document.querySelectorAll<HTMLElement>(
    ".editor-group-body, .editor-group-header, .pane-toolbar, .toolbar, .status, .desktop-sidebar, .desktop-right-sidebar, .desktop-bottom-panel"));

  function applyVisibility(animate = false) {
    const revision = ++visibilityRevision;
    const visible = hasImage && enabled;
    const surfaces = animate ? panels() : [];
    if (animate) {
      root.setAttribute("data-backdrop-fading", "");
      // 開始色を確定してから切り替える。反転時も現在の色から連続して変化する。
      for (const surface of surfaces) void getComputedStyle(surface).backgroundColor;
      if (visible) layer.hidden = false;
    } else {
      root.removeAttribute("data-backdrop-fading");
      layer.hidden = !visible;
    }
    root.toggleAttribute("data-wallpaper", visible);
    syncControls();
    onChange();
    if (!animate) return;

    // CSSの実際の完了を待つ。壁紙自体は不透明なまま、背景色が覆い終わってから隠す。
    for (const surface of surfaces) void getComputedStyle(surface).backgroundColor;
    const transitions = surfaces.flatMap(surface => surface.getAnimations()).filter(animation =>
      animation instanceof CSSTransition && animation.transitionProperty === "background-color");
    void Promise.all(transitions.map(animation => animation.finished.catch(() => {}))).then(() => {
      if (revision !== visibilityRevision) return;
      layer.hidden = !visible;
      root.removeAttribute("data-backdrop-fading");
    });
  }
  function setEnabled(value: boolean) {
    enabled = value;
    applyVisibility(true);
    try { localStorage.setItem(enabledKey, String(enabled)); }
    catch { message("壁紙の表示設定を保存できませんでした。この起動中だけ有効です。", true); }
  }
  function applyLayout() {
    root.style.setProperty("--wallpaper-fit", layout.fit);
    root.style.setProperty("--wallpaper-position", `${layout.x}% ${layout.y}%`);
    syncControls();
  }
  function saveLayout() {
    applyLayout();
    try { localStorage.setItem(layoutKey, JSON.stringify(layout)); }
    catch { message("壁紙の表示設定を保存できませんでした。この起動中だけ有効です。", true); }
  }
  applyLayout();
  async function apply(url: string | null) {
    if (url) {
      // 描画できる画像が用意できるまで、現在の壁紙と表示状態を維持する。
      const next = layer.cloneNode(false) as HTMLImageElement;
      next.src = url;
      await next.decode();
      layer.replaceWith(next);
      layer = next;
    }
    hasImage = !!url;
    previewSrc = url ?? "";
    if (!url) layer.removeAttribute("src");
    applyVisibility();
  }
  function busy(value: boolean) {
    loading = value;
    syncControls();
    onChange();
  }
  async function choose() {
    if (!desktop.wallpaper || loading) return;
    const file = await pickFile(wallpaperExtensions.map(extension => `.${extension}`).join(","));
    if (!file) return;
    busy(true);
    message("");
    try {
      await apply(await saveWallpaperFile(file, (bytes, type) => desktop.wallpaper!("save", bytes, type)));
      setEnabled(true);
    } catch (error) {
      message(error instanceof UnsupportedWallpaperError
        ? `対応していない形式です。${wallpaperExtensions.join("・")} の画像を選んでください。`
        : "壁紙を読み込めないか、保存できませんでした。", true);
    }
    finally { busy(false); }
  }
  async function remove() {
    busy(true);
    try { await apply(await desktop.wallpaper!("remove")); message(""); }
    catch { message("壁紙を削除できませんでした。", true); }
    finally { busy(false); }
  }
  busy(true);
  void desktop.wallpaper?.("read").then(apply).catch(() => {
    message("保存した壁紙を読み込めませんでした。画像を選び直してください。", true);
  }).finally(() => busy(false));
  if (!desktop.wallpaper) { panel.sync({ chooseDisabled: true }); message("この環境では壁紙を選択できません。"); }
  return {
    get loading() { return loading; },
    get hasImage() { return hasImage; },
    get visible() { return hasImage && enabled; },
    setEnabled,
    choose,
    remove,
    setFit(fit: string) { layout.fit = fit === "contain" ? "contain" : "cover"; saveLayout(); },
    setX(x: number) { layout.x = x; saveLayout(); },
    setY(y: number) { layout.y = y; saveLayout(); },
    center() { layout.x = layout.y = 50; saveLayout(); },
    /** ドラッグ中の位置。保存は commitPosition で行う。 */
    previewPosition(x: number, y: number) { layout.x = x; layout.y = y; applyLayout(); },
    commitPosition() { saveLayout(); },
  };
}

export type WallpaperSettings = ReturnType<typeof installWallpaper>;
