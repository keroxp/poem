/** 設定の「ウィンドウ」タブの表示状態。壁紙と背景の設定が、同じ画面へ書き込む。 */
export const wallpaperExtensions = ["png", "jpg", "jpeg", "gif", "webp", "avif", "bmp"] as const;
export type WallpaperFit = "cover" | "contain";
export interface WallpaperLayout { fit: WallpaperFit; x: number; y: number }
export type SlideshowUnit = "seconds" | "minutes";
export type SlideshowOrder = "sequential" | "random";
export interface SlideshowConfig {
  enabled: boolean;
  interval: number;
  unit: SlideshowUnit;
  order: SlideshowOrder;
}
export interface WallpaperThumbnail {
  id: string;
  label: string;
  src: string;
  current: "true" | null;
  dragging: boolean;
  drop: "before" | "after" | null;
}

export interface WindowViewState {
  toggleDisabled: boolean;
  chooseDisabled: boolean;
  removeDisabled: boolean;
  prevNextDisabled: boolean;
  fitDisabled: boolean;
  transparencyDisabled: boolean;
  xDisabled: boolean;
  yDisabled: boolean;
  centerDisabled: boolean;
  previewHidden: boolean;
  previewSrc: string | null;
  movable: boolean;
  items: WallpaperThumbnail[];
  empty: boolean;
  countText: string;
  countHidden: boolean;
  hintHidden: boolean;
  activeLabel: string;
  xText: string;
  yText: string;
  transparencyText: string;
  status: string;
  statusHidden: boolean;
  failed: boolean;
  backgroundStatus: string;
  backgroundStatusHidden: boolean;
  /** スライドショーの操作可否と値。 */
  slideshowDisabled: boolean;
  slideshowFieldsDisabled: boolean;
  slideshowEnabled: boolean;
  slideshowInterval: number;
  slideshowUnit: SlideshowUnit;
  slideshowOrder: SlideshowOrder;
  slideshowIntervalMin: number;
  slideshowIntervalMax: number;
  /** 入力欄へ入れる値。入力欄の値は欄が持つので、変わるたびに各欄が書き込む。 */
  enabled: boolean;
  fit: WallpaperFit;
  x: number;
  y: number;
  transparency: number;
  /** 壁紙の画像の大きさ。プレビューのドラッグで、動かせる幅を求めるのに使う。 */
  naturalWidth: number;
  naturalHeight: number;
}

export const defaultLayout: WallpaperLayout = { fit: "cover", x: 50, y: 50 };
export const defaultSlideshow: SlideshowConfig = { enabled: false, interval: 5, unit: "minutes", order: "sequential" };

export const initialWindowState: WindowViewState = {
  toggleDisabled: true, chooseDisabled: false, removeDisabled: true, prevNextDisabled: true,
  fitDisabled: true, transparencyDisabled: true, xDisabled: true, yDisabled: true, centerDisabled: true,
  previewHidden: true, previewSrc: null, movable: false,
  items: [], empty: true, countText: "", countHidden: true, hintHidden: true, activeLabel: "",
  xText: "50%", yText: "50%", transparencyText: "20%",
  status: "", statusHidden: true, failed: false, backgroundStatus: "", backgroundStatusHidden: true,
  slideshowDisabled: true, slideshowFieldsDisabled: true,
  slideshowEnabled: false, slideshowInterval: defaultSlideshow.interval, slideshowUnit: defaultSlideshow.unit,
  slideshowOrder: defaultSlideshow.order, slideshowIntervalMin: 1, slideshowIntervalMax: 1440,
  enabled: true, fit: "cover", x: 50, y: 50, transparency: 20, naturalWidth: 0, naturalHeight: 0,
};

export function normalizeLayout(raw: unknown): WallpaperLayout {
  if (!raw || typeof raw !== "object") return { ...defaultLayout };
  const value = raw as Record<string, unknown>;
  return {
    fit: value.fit === "contain" ? "contain" : "cover",
    x: typeof value.x === "number" && Number.isFinite(value.x) ? Math.max(0, Math.min(100, Math.round(value.x))) : 50,
    y: typeof value.y === "number" && Number.isFinite(value.y) ? Math.max(0, Math.min(100, Math.round(value.y))) : 50,
  };
}

/** スライドショー間隔の最小・最大値。秒は短すぎると描画負荷が高いため5秒以上にする。 */
export function intervalBounds(unit: SlideshowUnit): { min: number; max: number } {
  return unit === "seconds" ? { min: 5, max: 3600 } : { min: 1, max: 1440 };
}

export function clampSlideshowInterval(value: unknown, unit: SlideshowUnit): number {
  const { min, max } = intervalBounds(unit);
  const fallback = unit === "seconds" ? 30 : defaultSlideshow.interval;
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function normalizeSlideshow(raw: unknown): SlideshowConfig {
  if (!raw || typeof raw !== "object") return { ...defaultSlideshow };
  const value = raw as Record<string, unknown>;
  const unit: SlideshowUnit = value.unit === "seconds" ? "seconds" : "minutes";
  return {
    enabled: value.enabled === true,
    unit,
    interval: clampSlideshowInterval(value.interval, unit),
    order: value.order === "random" ? "random" : "sequential",
  };
}

export function slideshowIntervalMs(config: Pick<SlideshowConfig, "interval" | "unit">): number {
  return config.interval * (config.unit === "seconds" ? 1000 : 60_000);
}

/** 壁紙の表示名。ファイル名が空なら番号で補う。 */
export function wallpaperLabel(name: string, index: number): string {
  const trimmed = name.trim();
  return trimmed || `壁紙 ${index + 1}`;
}

/** 順送り(+1)・逆送り(-1)で次に選ぶ壁紙ID。2枚未満なら null。 */
export function stepWallpaperId(ids: readonly string[], active: string | null, delta: 1 | -1): string | null {
  if (ids.length < 2) return null;
  const current = active ? ids.indexOf(active) : -1;
  const start = current < 0 ? 0 : current;
  return ids[(start + delta + ids.length) % ids.length]!;
}

/** スライドショーで次に表示する壁紙ID。ランダム時も現在と同じ画像は選ばない。 */
export function pickSlideshowNext(
  ids: readonly string[], active: string | null, order: SlideshowOrder, random: () => number = Math.random,
): string | null {
  if (ids.length < 2) return null;
  if (order === "sequential") return stepWallpaperId(ids, active, 1);
  const candidates = ids.filter(id => id !== active);
  if (!candidates.length) return null;
  const index = Math.min(candidates.length - 1, Math.max(0, Math.floor(random() * candidates.length)));
  return candidates[index]!;
}

/** ドラッグした壁紙 sourceId を targetId の前(after なら後ろ)へ移した並び。変化がなければ null。 */
export function reorderWallpaperIds(
  ids: readonly string[], sourceId: string, targetId: string, after: boolean,
): string[] | null {
  if (sourceId === targetId || !ids.includes(sourceId) || !ids.includes(targetId)) return null;
  const rest = ids.filter(id => id !== sourceId);
  const index = rest.indexOf(targetId);
  if (index < 0) return null;
  rest.splice(after ? index + 1 : index, 0, sourceId);
  return rest.every((id, i) => id === ids[i]) ? null : rest;
}

/** プレビューをドラッグした量から、新しい位置（0〜100）を求める。余白がない向きは動かさない。 */
export function draggedPosition(start: number, delta: number, gap: number) {
  return gap ? Math.max(0, Math.min(100, Math.round(start + delta / gap * 100))) : start;
}

/** プレビューの箱と画像の大きさから、位置を動かせる余白（px）を求める。fit は contain なら余白、cover なら切り抜き。 */
export function positionGap(fit: string, box: { width: number; height: number }, natural: { width: number; height: number }) {
  const scale = Math[fit === "contain" ? "min" : "max"](box.width / natural.width, box.height / natural.height);
  return { x: box.width - natural.width * scale, y: box.height - natural.height * scale };
}

interface ControlInput {
  loading: boolean;
  hasImage: boolean;
  count?: number;
  enabled: boolean;
  slideshowEnabled?: boolean;
  /** 画像が描かれていて、位置の余白を測れるか。 */
  measurable: boolean;
  /** 横・縦に余白（contain）か切り抜き（cover）があって、位置を動かせるか。 */
  movableX: boolean;
  movableY: boolean;
}

/** 読み込み・画像の有無・表示の有無・余白から、壁紙の各操作を押せるかを決める。 */
export function wallpaperControls({
  loading, hasImage, count = hasImage ? 1 : 0, enabled, slideshowEnabled = false, measurable, movableX, movableY,
}: ControlInput) {
  const unavailable = loading || !hasImage;
  const hasMultiple = count >= 2;
  const ready = !unavailable && enabled && measurable;
  const xDisabled = !ready || !movableX, yDisabled = !ready || !movableY;
  const centerDisabled = xDisabled && yDisabled;
  const slideshowDisabled = loading || !hasMultiple;
  return {
    chooseDisabled: loading,
    removeDisabled: unavailable,
    prevNextDisabled: loading || !hasMultiple,
    toggleDisabled: unavailable,
    fitDisabled: unavailable || !enabled,
    transparencyDisabled: unavailable || !enabled,
    xDisabled, yDisabled, centerDisabled,
    previewHidden: !hasImage,
    empty: !hasImage,
    countHidden: !hasImage,
    hintHidden: !hasImage,
    // 読み込み中も表示中の画像に合わせて案内を保つ。操作可否は centerDisabled が決める。
    movable: hasImage && enabled && measurable && (movableX || movableY),
    slideshowDisabled,
    slideshowFieldsDisabled: slideshowDisabled || !slideshowEnabled,
  };
}
