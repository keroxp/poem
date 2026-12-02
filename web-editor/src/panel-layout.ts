// サイドバー・下パネル・文字装飾バーの開閉と大きさ。保存した値の読み直しなど、DOM に触れない判断だけを置く。
// 反映(data-* 属性と CSS 変数)と保存は main.ts の installSidebarLayout が行う。

/** 保存するレイアウト。開閉は sidebarOpen などのキー、大きさは width などのキーで持つ。 */
export type PanelLayout = Record<string, any>;

/** 大きさを min〜max の整数に収める。 */
export const clampSize = (min: number, max: number, size: number) => Math.min(max, Math.max(min, Math.round(size)));

/** 保存した文字列からレイアウトを読む。壊れていれば空のレイアウト。 */
export function parseLayout(text: string | null): PanelLayout {
  try {
    const value = JSON.parse(text ?? "null");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}
