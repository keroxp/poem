import type { BackdropMenuContext, PoemDesktop, WallpaperCollection, WallpaperItem } from "./types.ts";
import type { windowStore } from "./store/window.ts";
import {
  clampSlideshowInterval, defaultLayout, intervalBounds, normalizeLayout, normalizeSlideshow,
  pickSlideshowNext, reorderWallpaperIds, slideshowIntervalMs, stepWallpaperId, wallpaperControls, wallpaperExtensions, wallpaperLabel,
  type SlideshowConfig, type SlideshowOrder, type SlideshowUnit, type WallpaperFit, type WallpaperLayout,
} from "./window-view.ts";
import type { wallpaperLayerAccess, wallpaperLayerStore } from "./store/wallpaper-layer.ts";

/** 壁紙のレイヤー(WallpaperLayer スタンザ)の状態と、寸法の読み取り。テストで poetic を読み込まないよう、呼び出し側から渡す。 */
export interface WallpaperLayer { store: typeof wallpaperLayerStore.actions; access: typeof wallpaperLayerAccess }

const legacyLayoutKey = "poem-wallpaper-layout";
const layoutsKey = "poem-wallpaper-layouts-v1";
const enabledKey = "poem-wallpaper-enabled";
const slideshowKey = "poem-wallpaper-slideshow-v1";

export interface WallpaperListEntry {
  id: string;
  name: string;
  label: string;
  active: boolean;
  layout: WallpaperLayout;
}

export interface WallpaperListSnapshot {
  enabled: boolean;
  active: string | null;
  count: number;
  items: WallpaperListEntry[];
  slideshow: SlideshowConfig;
}

export interface WallpaperBufferInput {
  bytes: Uint8Array;
  type: string;
  name: string;
  fileName?: string;
}

// ブラウザが <img> で描画できる形式。選択ダイアログの絞り込みと、保存前の拡張子の判定に使う。
export { wallpaperExtensions };

export class UnsupportedWallpaperError extends Error {
  constructor(name: string) { super(`Unsupported wallpaper file: ${name}`); this.name = "UnsupportedWallpaperError"; }
}

export function isSupportedWallpaperName(name: string) {
  const dot = name.lastIndexOf(".");
  return dot >= 0 && (wallpaperExtensions as readonly string[]).includes(name.slice(dot + 1).toLowerCase());
}

async function decodeImageBlob(blob: Blob): Promise<void> {
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
  } finally {
    URL.revokeObjectURL(url);
  }
}

// 保存を確定する前に拡張子とブラウザでのデコードを検証し、壊れたファイルや未対応の形式で旧壁紙を失わないようにする。
export async function saveWallpaperFile<T>(file: File, save: (bytes: Uint8Array, type: string, name: string) => Promise<T>): Promise<T> {
  if (!isSupportedWallpaperName(file.name)) throw new UnsupportedWallpaperError(file.name);
  await decodeImageBlob(file);
  return await save(new Uint8Array(await file.arrayBuffer()), file.type, file.name);
}

function readLegacyLayout(): WallpaperLayout | null {
  try {
    const raw = localStorage.getItem(legacyLayoutKey);
    return raw ? normalizeLayout(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

function readLayouts(): Record<string, WallpaperLayout> {
  try {
    const raw = JSON.parse(localStorage.getItem(layoutsKey) ?? "null");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const result: Record<string, WallpaperLayout> = {};
    for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
      result[id] = normalizeLayout(value);
    }
    return result;
  } catch {
    return {};
  }
}

function readSlideshow(): SlideshowConfig {
  try {
    return normalizeSlideshow(JSON.parse(localStorage.getItem(slideshowKey) ?? "null"));
  } catch {
    return normalizeSlideshow(null);
  }
}

function reducedMotion() {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function installWallpaper(panel: typeof windowStore.actions, desktop: PoemDesktop, layerParts: WallpaperLayer, onChange: () => void = () => {}) {
  const root = document.documentElement;
  let enabled = true;
  try { enabled = localStorage.getItem(enabledKey) !== "false"; } catch { /* 初期値を使う。 */ }
  const layouts = readLayouts();
  let legacyLayout = readLegacyLayout();
  let slideshow = readSlideshow();

  let items: WallpaperItem[] = [];
  let activeId: string | null = null;
  let loading = false;

  // 2層ダブルバッファ。画像切替時に背面(旧画像)と前面(新画像)を重ねてクロスフェードする。
  let frontSlot: 0 | 1 = 0;
  let displayedUrl: string | null = null;
  let isVisible = false;
  let visibilityRevision = 0;
  let switchRevision = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const activeItem = () => items.find(item => item.id === activeId) ?? null;
  const activeIndex = () => activeId ? items.findIndex(item => item.id === activeId) : -1;
  const currentLayout = () => (activeId && layouts[activeId]) ? layouts[activeId]! : defaultLayout;

  function applySlotStyle(slot: 0 | 1, layout: WallpaperLayout) {
    root.style.setProperty(`--wallpaper-slot${slot}-fit`, layout.fit);
    root.style.setProperty(`--wallpaper-slot${slot}-position`, `${layout.x}% ${layout.y}%`);
  }

  function applyPreviewStyle(layout: WallpaperLayout) {
    root.style.setProperty("--wallpaper-fit", layout.fit);
    root.style.setProperty("--wallpaper-position", `${layout.x}% ${layout.y}%`);
  }

  function syncLayers(patch: Partial<{
    front: 0 | 1;
    slot0Src: string | null; slot0Hidden: boolean; slot0Front: boolean; slot0Fading: boolean;
    slot1Src: string | null; slot1Hidden: boolean; slot1Front: boolean; slot1Fading: boolean;
  }>) {
    layerParts.store.sync(patch);
  }

  function setFrontHidden(hidden: boolean) {
    if (frontSlot === 0) {
      syncLayers({ slot0Hidden: hidden, slot0Front: true, slot0Fading: false, slot1Hidden: true, slot1Front: false, slot1Fading: false });
    } else {
      syncLayers({ slot1Hidden: hidden, slot1Front: true, slot1Fading: false, slot0Hidden: true, slot0Front: false, slot0Fading: false });
    }
  }

  function message(text: string, failed = false) {
    panel.sync({ status: text, statusHidden: !text, failed });
  }

  function saveLayouts() {
    try { localStorage.setItem(layoutsKey, JSON.stringify(layouts)); }
    catch { message("壁紙の表示設定を保存できませんでした。この起動中だけ有効です。", true); }
  }

  function saveSlideshow() {
    try { localStorage.setItem(slideshowKey, JSON.stringify(slideshow)); }
    catch { message("スライドショーの設定を保存できませんでした。この起動中だけ有効です。", true); }
  }

  function syncControls() {
    const hasImage = items.length > 0 && activeId !== null;
    const layout = currentLayout();
    const layer = layerParts.access.measure();
    const { width, height } = layer;
    if (width > 0 && height > 0) root.style.setProperty("--wallpaper-preview-ratio", `${width} / ${height}`);
    const measurable = hasImage && enabled && layer.complete && layer.naturalWidth > 0 && layer.naturalHeight > 0 && width > 0 && height > 0;
    // contain は余白、cover は切り抜きが生じる方向だけ位置を変えられる。
    const scale = measurable ? Math[layout.fit === "contain" ? "min" : "max"](
      width / layer.naturalWidth, height / layer.naturalHeight) : 0;
    const current = activeItem();
    const index = activeIndex();
    const bounds = intervalBounds(slideshow.unit);
    panel.sync({
      ...wallpaperControls({
        loading, hasImage, count: items.length, enabled, slideshowEnabled: slideshow.enabled, measurable,
        movableX: Math.abs(width - layer.naturalWidth * scale) >= 0.5,
        movableY: Math.abs(height - layer.naturalHeight * scale) >= 0.5,
      }),
      items: items.map((item, idx) => ({
        id: item.id,
        label: wallpaperLabel(item.name, idx),
        src: item.url,
        current: item.id === activeId ? "true" : null,
        dragging: false,
        drop: null,
      })),
      countText: items.length > 0 ? `${items.length}枚` : "",
      activeLabel: current && index >= 0 ? `${index + 1} / ${items.length} · ${wallpaperLabel(current.name, index)}` : "",
      previewSrc: current?.url ?? null,
      xText: `${layout.x}%`, yText: `${layout.y}%`,
      enabled, fit: layout.fit, x: layout.x, y: layout.y,
      naturalWidth: layer.naturalWidth, naturalHeight: layer.naturalHeight,
      slideshowEnabled: slideshow.enabled,
      slideshowInterval: slideshow.interval,
      slideshowUnit: slideshow.unit,
      slideshowOrder: slideshow.order,
      slideshowIntervalMin: bounds.min,
      slideshowIntervalMax: bounds.max,
    });
  }
  window.addEventListener("resize", syncControls);

  function clearTimer() {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  }

  function nextSlide() {
    return pickSlideshowNext(items.map(item => item.id), activeId, slideshow.order);
  }

  function syncTimer() {
    clearTimer();
    if (!slideshow.enabled || !enabled || items.length < 2 || loading || document.hidden) return;
    timer = setTimeout(() => {
      timer = undefined;
      if (!slideshow.enabled || !enabled || items.length < 2 || loading || document.hidden) return;
      const next = nextSlide();
      if (!next) return;
      void select(next, { crossfade: true }).catch(console.error);
    }, slideshowIntervalMs(slideshow));
  }
  document.addEventListener("visibilitychange", syncTimer);

  function applyVisibility(animate = false) {
    const revision = ++visibilityRevision;
    const hasImage = items.length > 0 && activeId !== null;
    const visible = hasImage && enabled;
    isVisible = visible;
    if (animate) {
      root.setAttribute("data-backdrop-fading", "");
      // 開始色を確定してから切り替える。反転時も現在の色から連続して変化する。
      void getComputedStyle(document.body).backgroundColor;
      if (visible) setFrontHidden(false);
    } else {
      root.removeAttribute("data-backdrop-fading");
      setFrontHidden(!visible);
    }
    root.toggleAttribute("data-wallpaper", visible);
    syncControls();
    syncTimer();
    onChange();
    if (!animate) return;

    // CSSの実際の完了を待つ。壁紙自体は不透明なまま、背景色が覆い終わってから隠す。
    void getComputedStyle(document.body).backgroundColor;
    const surfaces = ".editor-group-body, .editor-group-header, .pane-toolbar, .toolbar, .status, .desktop-sidebar, .desktop-right-sidebar, .desktop-bottom-panel";
    const transitions = document.getAnimations().filter(animation =>
      animation instanceof CSSTransition && animation.transitionProperty === "background-color"
      && animation.effect instanceof KeyframeEffect && animation.effect.target?.matches(surfaces));
    void Promise.all(transitions.map(animation => animation.finished.catch(() => {}))).then(() => {
      if (revision !== visibilityRevision) return;
      setFrontHidden(!visible);
      root.removeAttribute("data-backdrop-fading");
    });
  }

  async function renderActive(crossfade = false, reveal = false) {
    const revision = ++switchRevision;
    const current = activeItem();
    if (!current) {
      displayedUrl = null;
      isVisible = false;
      syncLayers({
        front: 0,
        slot0Src: null, slot0Hidden: true, slot0Front: true, slot0Fading: false,
        slot1Src: null, slot1Hidden: true, slot1Front: false, slot1Fading: false,
      });
      frontSlot = 0;
      applyPreviewStyle(defaultLayout);
      applyVisibility(false);
      return;
    }

    // 描画できる画像が用意できるまで、現在の壁紙と表示状態を維持する。
    const nextImage = new Image();
    nextImage.src = current.url;
    await nextImage.decode();
    if (revision !== switchRevision) return;

    const layout = currentLayout();
    applyPreviewStyle(layout);

    const visible = enabled;
    const canCrossfade = crossfade && visible && isVisible && displayedUrl !== null && displayedUrl !== current.url && !reducedMotion();
    displayedUrl = current.url;

    if (canCrossfade) {
      const nextSlot: 0 | 1 = frontSlot === 0 ? 1 : 0;
      frontSlot = nextSlot;
      isVisible = true;
      applySlotStyle(nextSlot, layout);
      root.removeAttribute("data-backdrop-fading");
      root.toggleAttribute("data-wallpaper", true);
      if (nextSlot === 0) {
        syncLayers({
          front: 0,
          slot0Src: current.url, slot0Hidden: false, slot0Front: true, slot0Fading: true,
          slot1Hidden: false, slot1Front: false, slot1Fading: false,
        });
      } else {
        syncLayers({
          front: 1,
          slot1Src: current.url, slot1Hidden: false, slot1Front: true, slot1Fading: true,
          slot0Hidden: false, slot0Front: false, slot0Fading: false,
        });
      }
      syncControls();
      syncTimer();
      onChange();

      // 前面レイヤーのクロスフェード完了後に背面レイヤーを隠す。
      void getComputedStyle(document.body).backgroundColor;
      const animations = document.getAnimations().filter(animation =>
        animation.effect instanceof KeyframeEffect
        && animation.effect.target?.matches('.wallpaper-layer[data-fading="true"]'));
      void Promise.all(animations.map(animation => animation.finished.catch(() => {}))).then(() => {
        if (revision !== switchRevision) return;
        if (nextSlot === 0) {
          syncLayers({ slot0Fading: false, slot1Hidden: true, slot1Front: false, slot1Fading: false });
        } else {
          syncLayers({ slot1Fading: false, slot0Hidden: true, slot0Front: false, slot0Fading: false });
        }
      });
      return;
    }

    // クロスフェードなし（初回読み込み・非表示時・視差効果を減らす設定）。
    applySlotStyle(frontSlot, layout);
    if (frontSlot === 0) {
      syncLayers({
        front: 0,
        slot0Src: current.url, slot0Hidden: !visible, slot0Front: true, slot0Fading: false,
        slot1Hidden: true, slot1Front: false, slot1Fading: false,
      });
    } else {
      syncLayers({
        front: 1,
        slot1Src: current.url, slot1Hidden: !visible, slot1Front: true, slot1Fading: false,
        slot0Hidden: true, slot0Front: false, slot0Fading: false,
      });
    }
    applyVisibility(reveal && visible);
  }

  function setEnabled(value: boolean) {
    // 表示の再開時だけ1枚進める。画像を直接選んだ場合はその選択を優先する。
    if (value && !enabled && slideshow.enabled && !loading) {
      const next = nextSlide();
      if (next) return select(next, { activate: true, crossfade: false });
    }
    setVisibility(value);
  }

  function setVisibility(value: boolean) {
    enabled = value;
    applyVisibility(true);
    try { localStorage.setItem(enabledKey, String(enabled)); }
    catch { message("壁紙の表示設定を保存できませんでした。この起動中だけ有効です。", true); }
  }

  function updateLayout(patch: Partial<WallpaperLayout>, commit: boolean) {
    if (!activeId) return;
    const next = normalizeLayout({ ...currentLayout(), ...patch });
    layouts[activeId] = next;
    applySlotStyle(frontSlot, next);
    applyPreviewStyle(next);
    syncControls();
    if (commit) saveLayouts();
  }

  function busy(value: boolean) {
    loading = value;
    syncControls();
    syncTimer();
    onChange();
  }

  async function addFiles(files: File[]) {
    if (!desktop.wallpaper || loading || !files.length) return;
    busy(true);
    message("");
    let addedCount = 0;
    let unsupported = false;
    let failedCount = 0;
    try {
      for (const file of files) {
        try {
          const item = await saveWallpaperFile(file, (bytes, type, name) => desktop.wallpaper!("add", bytes, type, name));
          items = [...items, item];
          activeId = item.id;
          if (!layouts[item.id]) layouts[item.id] = { ...defaultLayout };
          addedCount++;
        } catch (error) {
          failedCount++;
          if (error instanceof UnsupportedWallpaperError) unsupported = true;
        }
      }
      if (addedCount > 0) {
        saveLayouts();
        const wasEnabled = enabled;
        enabled = true;
        try { localStorage.setItem(enabledKey, "true"); } catch {}
        await renderActive(wasEnabled && items.length > 1);
      }
      if (failedCount > 0) {
        const reason = unsupported
          ? `対応していない形式が含まれています。${wallpaperExtensions.join("・")} の画像を選んでください。`
          : "一部の壁紙を読み込めないか、保存できませんでした。";
        message(addedCount > 0 ? `${addedCount}枚追加しました。${reason}` : (
          unsupported
            ? `対応していない形式です。${wallpaperExtensions.join("・")} の画像を選んでください。`
            : "壁紙を読み込めないか、保存できませんでした。"
        ), true);
      }
    } finally {
      busy(false);
    }
  }

  async function select(id: string, { activate = false, crossfade = true }: { activate?: boolean; crossfade?: boolean } = {}) {
    if (!desktop.wallpaper || loading) return;
    if (!items.some(item => item.id === id)) return;
    const same = activeId === id;
    if (same) {
      if (activate && !enabled) setVisibility(true);
      else syncTimer();
      return;
    }
    const previous = activeId;
    activeId = id;
    const reveal = activate && !enabled;
    if (reveal) {
      enabled = true;
      try { localStorage.setItem(enabledKey, "true"); } catch {}
    }
    try {
      await desktop.wallpaper("select", id);
      await renderActive(crossfade, reveal);
    } catch {
      if (activeId !== id) return;
      activeId = previous;
      if (reveal && enabled) applyVisibility(true);
      message("壁紙を切り替えられませんでした。", true);
      syncControls();
      syncTimer();
    }
  }

  async function step(delta: 1 | -1) {
    const next = stepWallpaperId(items.map(item => item.id), activeId, delta);
    if (!next) return;
    await select(next, { activate: true, crossfade: true });
  }

  async function reorder(sourceId: string, targetId: string, after: boolean) {
    if (!desktop.wallpaper || loading) return;
    const nextIds = reorderWallpaperIds(items.map(item => item.id), sourceId, targetId, after);
    if (!nextIds) return;
    const previous = items;
    const byId = new Map(items.map(item => [item.id, item]));
    items = nextIds.map(id => byId.get(id)!);
    syncControls();
    syncTimer();
    try {
      await desktop.wallpaper("reorder", nextIds);
    } catch {
      items = previous;
      message("壁紙の順番を保存できませんでした。", true);
      syncControls();
      syncTimer();
    }
  }

  function openItemMenu(id: string) {
    if (loading || !items.some(item => item.id === id)) return;
    desktop.showWallpaperItemMenu?.(id, { active: id === activeId });
  }

  async function remove(id?: string) {
    if (!desktop.wallpaper || loading) return;
    const target = id ?? activeId;
    if (!target) return;
    busy(true);
    try {
      const result = await desktop.wallpaper("remove", target);
      items = items.filter(item => item.id !== target);
      delete layouts[target];
      saveLayouts();
      activeId = result.active && items.some(item => item.id === result.active)
        ? result.active
        : (items[0]?.id ?? null);
      await renderActive(items.length > 0);
      message("");
    } catch {
      message("壁紙を削除できませんでした。", true);
    } finally {
      busy(false);
    }
  }

  function updateSlideshow(patch: Partial<SlideshowConfig>) {
    const nextUnit = patch.unit ?? slideshow.unit;
    const nextInterval = patch.interval !== undefined
      ? clampSlideshowInterval(patch.interval, nextUnit)
      : (patch.unit && patch.unit !== slideshow.unit
        ? clampSlideshowInterval(slideshow.interval, nextUnit)
        : slideshow.interval);
    slideshow = {
      enabled: patch.enabled ?? slideshow.enabled,
      unit: nextUnit,
      interval: nextInterval,
      order: patch.order ?? slideshow.order,
    };
    saveSlideshow();
    syncControls();
    syncTimer();
  }

  function toggleSlideshow() {
    if (items.length < 2 || loading) return;
    updateSlideshow({ enabled: !slideshow.enabled });
  }

  applySlotStyle(0, defaultLayout);
  applySlotStyle(1, defaultLayout);
  applyPreviewStyle(defaultLayout);

  busy(true);
  void desktop.wallpaper?.("list").then(async (collection: WallpaperCollection) => {
    items = Array.isArray(collection?.items) ? collection.items : [];
    activeId = collection?.active && items.some(item => item.id === collection.active)
      ? collection.active
      : (items[0]?.id ?? null);
    // 旧単一レイアウト設定があり、個別レイアウトがまだ無ければ最初の1枚へ引き継ぐ。
    if (legacyLayout && activeId && !layouts[activeId] && Object.keys(layouts).length === 0) {
      layouts[activeId] = legacyLayout;
      legacyLayout = null;
      saveLayouts();
    }
    // すでに消えた壁紙IDのレイアウト設定を掃除する。
    const valid = new Set(items.map(item => item.id));
    let cleaned = false;
    for (const id of Object.keys(layouts)) {
      if (!valid.has(id)) {
        delete layouts[id];
        cleaned = true;
      }
    }
    if (cleaned) saveLayouts();
    await renderActive(false);
  }).catch(() => {
    message("保存した壁紙を読み込めませんでした。画像を選び直してください。", true);
  }).finally(() => busy(false));

  if (!desktop.wallpaper) {
    panel.sync({ chooseDisabled: true });
    message("この環境では壁紙を選択できません。");
  }

  function ensureReadyForCli() {
    if (!desktop.wallpaper) throw new Error("この環境では壁紙を操作できません");
    if (loading) throw new Error("壁紙を読み込み中です。少し待ってから再実行してください");
  }

  function listSnapshot(): WallpaperListSnapshot {
    return {
      enabled,
      active: activeId,
      count: items.length,
      items: items.map((item, idx) => ({
        id: item.id,
        name: item.name,
        label: wallpaperLabel(item.name, idx),
        active: item.id === activeId,
        layout: { ...(layouts[item.id] ?? defaultLayout) },
      })),
      slideshow: { ...slideshow },
    };
  }

  async function addBuffers(entries: WallpaperBufferInput[]) {
    ensureReadyForCli();
    if (!entries.length) throw new Error("追加する壁紙ファイルを指定してください");
    busy(true);
    message("");
    const previousItems = items;
    const previousActiveId = activeId;
    const added: { id: string; name: string; label: string }[] = [];
    const addedLayoutIds: string[] = [];
    try {
      // 全件の形式とデコードを先に検証し、壊れた画像で中途半端に追加しないようにする。
      for (const entry of entries) {
        const checkName = entry.fileName || entry.name;
        if (!isSupportedWallpaperName(checkName)) {
          throw new Error(`対応していない画像形式です: ${checkName}（${wallpaperExtensions.join("・")} のみ）`);
        }
        const bytes = entry.bytes instanceof Uint8Array ? entry.bytes : new Uint8Array(entry.bytes);
        try {
          await decodeImageBlob(new Blob([new Uint8Array(bytes)], { type: entry.type || "" }));
        } catch {
          throw new Error(`画像を読み込めません（ファイルが壊れている可能性があります）: ${checkName}`);
        }
      }
      for (const entry of entries) {
        const bytes = entry.bytes instanceof Uint8Array ? entry.bytes : new Uint8Array(entry.bytes);
        const item = await desktop.wallpaper!("add", bytes, entry.type || "", entry.name);
        items = [...items, item];
        activeId = item.id;
        if (!layouts[item.id]) {
          layouts[item.id] = { ...defaultLayout };
          addedLayoutIds.push(item.id);
        }
        added.push({ id: item.id, name: item.name, label: wallpaperLabel(item.name, items.length - 1) });
      }
      saveLayouts();
      const wasEnabled = enabled;
      enabled = true;
      try { localStorage.setItem(enabledKey, "true"); } catch {}
      await renderActive(wasEnabled && items.length > 1);
      return { added, active: activeId, enabled, count: items.length };
    } catch (error) {
      if (added.length > 0) {
        // 途中失敗時は追加済みアイテムを可能な限り巻き戻し、ディスクと描画の整合性を保つ。
        const rollbackFailed = new Set<string>();
        for (const item of [...added].reverse()) {
          try {
            await desktop.wallpaper!("remove", item.id);
          } catch {
            rollbackFailed.add(item.id);
          }
        }
        if (rollbackFailed.size === 0) {
          items = previousItems;
          activeId = previousActiveId;
          for (const id of addedLayoutIds) delete layouts[id];
          if (previousActiveId) {
            await desktop.wallpaper!("select", previousActiveId).catch(() => {});
          }
        } else {
          items = items.filter(item => !added.some(a => a.id === item.id) || rollbackFailed.has(item.id));
          if (!items.some(item => item.id === activeId)) {
            activeId = items.some(item => item.id === previousActiveId) ? previousActiveId : (items[0]?.id ?? null);
          }
          for (const id of addedLayoutIds) {
            if (!rollbackFailed.has(id)) delete layouts[id];
          }
        }
        saveLayouts();
        await renderActive(false).catch(() => {});
      }
      throw error;
    } finally {
      busy(false);
    }
  }

  async function selectById(id: string, { show = false }: { show?: boolean } = {}) {
    ensureReadyForCli();
    if (!items.some(item => item.id === id)) throw new Error(`壁紙が見つかりません: ${id}`);
    const same = activeId === id;
    if (same) {
      if (show && !enabled) setVisibility(true);
      else syncTimer();
      return listSnapshot();
    }
    const previous = activeId;
    const wasEnabled = enabled;
    const reveal = show && !enabled;
    busy(true);
    activeId = id;
    if (reveal) {
      enabled = true;
      try { localStorage.setItem(enabledKey, "true"); } catch {}
    }
    let selectedOnDisk = false;
    try {
      await desktop.wallpaper!("select", id);
      selectedOnDisk = true;
      await renderActive(true, reveal);
      return listSnapshot();
    } catch (error) {
      activeId = previous;
      enabled = wasEnabled;
      try { localStorage.setItem(enabledKey, String(enabled)); } catch {}
      if (selectedOnDisk && previous) {
        await desktop.wallpaper!("select", previous).catch(() => {});
      }
      applyVisibility(false);
      throw new Error(`壁紙を切り替えられませんでした: ${String((error as Error)?.message || error)}`);
    } finally {
      busy(false);
    }
  }

  async function stepBy(delta: 1 | -1) {
    ensureReadyForCli();
    const next = stepWallpaperId(items.map(item => item.id), activeId, delta);
    if (!next) throw new Error("切り替える壁紙が2枚以上ありません");
    return selectById(next, { show: true });
  }

  async function reorderAll(ids: string[]) {
    ensureReadyForCli();
    const byId = new Map(items.map(item => [item.id, item]));
    if (ids.length !== byId.size || new Set(ids).size !== byId.size || ids.some(id => !byId.has(id))) {
      throw new Error("指定された壁紙 ID の並びが現在の登録一覧と一致しません");
    }
    const unchanged = items.every((item, index) => item.id === ids[index]);
    if (!unchanged) {
      busy(true);
      try {
        await desktop.wallpaper!("reorder", ids);
        items = ids.map(id => byId.get(id)!);
        syncControls();
        syncTimer();
      } finally {
        busy(false);
      }
    }
    return listSnapshot();
  }

  async function removeById(id?: string, { all = false }: { all?: boolean } = {}) {
    ensureReadyForCli();
    if (all) {
      const removed = items.map(item => item.id);
      if (!removed.length) return { removed, active: null, count: 0 };
      busy(true);
      try {
        await desktop.wallpaper!("remove");
        items = [];
        for (const key of Object.keys(layouts)) delete layouts[key];
        saveLayouts();
        activeId = null;
        await renderActive(false);
        message("");
        return { removed, active: null, count: 0 };
      } finally {
        busy(false);
      }
    }
    if (!id) throw new Error("削除する壁紙 ID または --all を指定してください");
    if (!items.some(item => item.id === id)) throw new Error(`壁紙が見つかりません: ${id}`);
    busy(true);
    try {
      const result = await desktop.wallpaper!("remove", id);
      items = items.filter(item => item.id !== id);
      delete layouts[id];
      saveLayouts();
      activeId = result.active && items.some(item => item.id === result.active)
        ? result.active
        : (items[0]?.id ?? null);
      await renderActive(items.length > 0);
      message("");
      return { removed: [id], active: activeId, count: items.length };
    } finally {
      busy(false);
    }
  }

  function updateLayoutFor(id: string | null, patch: Partial<WallpaperLayout>) {
    ensureReadyForCli();
    const targetId = id || activeId;
    if (!targetId) throw new Error("対象の壁紙がありません（壁紙が登録されていないか未選択です）");
    if (!items.some(item => item.id === targetId)) throw new Error(`壁紙が見つかりません: ${targetId}`);
    const next = normalizeLayout({ ...(layouts[targetId] ?? defaultLayout), ...patch });
    layouts[targetId] = next;
    saveLayouts();
    if (targetId === activeId) {
      applySlotStyle(frontSlot, next);
      applyPreviewStyle(next);
      syncControls();
    }
    return { id: targetId, layout: { ...next } };
  }

  return {
    get loading() { return loading; },
    get hasImage() { return items.length > 0 && activeId !== null; },
    get count() { return items.length; },
    get visible() { return items.length > 0 && activeId !== null && enabled; },
    setEnabled,
    choose: (file: File) => addFiles([file]),
    addFiles,
    select: (id: string) => select(id, { crossfade: true }),
    selectAndShow: (id: string) => select(id, { activate: true, crossfade: true }),
    next: () => step(1),
    prev: () => step(-1),
    reorder,
    openItemMenu,
    remove,
    list(): WallpaperListSnapshot {
      ensureReadyForCli();
      return listSnapshot();
    },
    addBuffers,
    selectById,
    stepBy,
    reorderAll,
    removeById,
    updateLayoutFor,
    setFit(fit: string) { updateLayout({ fit: fit === "contain" ? "contain" : "cover" as WallpaperFit }, true); },
    setX(x: number) { updateLayout({ x }, true); },
    setY(y: number) { updateLayout({ y }, true); },
    center() { updateLayout({ x: 50, y: 50 }, true); },
    /** ドラッグ中の位置。保存は commitPosition で行う。 */
    previewPosition(x: number, y: number) { updateLayout({ x, y }, false); },
    commitPosition() { saveLayouts(); },
    setSlideshowEnabled(value: boolean) { updateSlideshow({ enabled: value }); },
    setSlideshowInterval(value: number) { updateSlideshow({ interval: value }); },
    setSlideshowUnit(unit: SlideshowUnit) { updateSlideshow({ unit }); },
    setSlideshowOrder(order: SlideshowOrder) { updateSlideshow({ order }); },
    toggleSlideshow,
    menuContext(): BackdropMenuContext {
      return {
        items: items.map((item, idx) => ({ id: item.id, label: wallpaperLabel(item.name, idx) })),
        active: activeId,
        slideshow: slideshow.enabled,
      };
    },
    getState() {
      return { enabled, layouts: { ...layouts }, slideshow: { ...slideshow } };
    },
    applyPatch(patch: { enabled?: boolean; layouts?: Record<string, Partial<WallpaperLayout>>; slideshow?: Partial<SlideshowConfig> }) {
      if (patch.layouts) {
        for (const [id, layout] of Object.entries(patch.layouts)) {
          layouts[id] = normalizeLayout({ ...(layouts[id] ?? defaultLayout), ...layout });
        }
        saveLayouts();
      }
      if (patch.slideshow) {
        slideshow = normalizeSlideshow({ ...slideshow, ...patch.slideshow });
        saveSlideshow();
      }
      if (activeId) {
        const layout = currentLayout();
        applySlotStyle(frontSlot, layout);
        applyPreviewStyle(layout);
      }
      if (typeof patch.enabled === "boolean" && patch.enabled !== enabled) {
        setVisibility(patch.enabled);
      } else {
        syncControls();
        syncTimer();
      }
    },
  };
}

export type WallpaperSettings = ReturnType<typeof installWallpaper>;
