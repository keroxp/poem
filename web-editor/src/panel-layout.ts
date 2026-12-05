// サイドバー・下パネル・文字装飾バーの開閉と大きさ。保存した値の読み直しなど、DOM に触れない判断だけを置く。
// 反映(data-* 属性と CSS 変数)と保存は main.ts の installSidebarLayout が行う。

/** 保存するレイアウト。開閉は sidebarOpen などのキー、大きさは width などのキーで持つ。 */
export type PanelLayout = Record<string, any>;

/** ウィンドウが狭くても、エディタ部分に残す最小の幅と高さ。 */
export const editorMinWidth = 320;
export const editorMinHeight = 160;

/** 保存値のうち真偽値として読むキーと、数値として読むキー。 */
export const layoutFlagKeys = ["sidebarOpen", "rightOpen", "bottomOpen", "formatOpen"] as const;
export const layoutSizeKeys = ["width", "rightWidth", "bottomHeight"] as const;

/** 大きさを min〜max の整数に収める。 */
export const clampSize = (min: number, max: number, size: number) =>
  Number.isFinite(size) ? Math.min(max, Math.max(min, Math.round(size))) : min;

/**
 * パネルの実効的な大きさ。min〜max に収めたうえで、置けるスペース(room)を超えないようにする。
 * スペースが min より狭いときは、スペースいっぱいまで縮める(負の値にはしない)。
 */
export function fitSize(min: number, max: number, size: number, room: number) {
  const upper = Math.max(0, Math.min(max, room));
  return clampSize(Math.min(min, upper), upper, size);
}

/** 保存した文字列からレイアウトを読む。壊れていれば空のレイアウト。値の型が合わない項目は捨てる。 */
export function parseLayout(text: string | null): PanelLayout {
  let value: unknown;
  try {
    value = JSON.parse(text ?? "null");
  } catch {
    return {};
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const source = value as Record<string, unknown>;
  const layout: PanelLayout = {};
  for (const key of layoutFlagKeys) {
    if (typeof source[key] === "boolean") layout[key] = source[key];
  }
  for (const key of layoutSizeKeys) {
    const size = source[key];
    if (typeof size === "number" && Number.isFinite(size)) layout[key] = size;
  }
  return layout;
}
