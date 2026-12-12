/** 設定の「ウィンドウ」タブの表示状態。壁紙と背景の設定が、同じ画面へ書き込む。 */
export interface WindowViewState {
  toggleDisabled: boolean;
  chooseDisabled: boolean;
  removeDisabled: boolean;
  fitDisabled: boolean;
  transparencyDisabled: boolean;
  xDisabled: boolean;
  yDisabled: boolean;
  centerDisabled: boolean;
  previewHidden: boolean;
  previewSrc: string | null;
  movable: boolean;
  xText: string;
  yText: string;
  transparencyText: string;
  status: string;
  statusHidden: boolean;
  failed: boolean;
  backgroundStatus: string;
  backgroundStatusHidden: boolean;
  /** 入力欄へ入れる値。入力欄の値は欄が持つので、変わるたびに各欄が書き込む。 */
  enabled: boolean;
  fit: string;
  x: number;
  y: number;
  transparency: number;
  /** 壁紙の画像の大きさ。プレビューのドラッグで、動かせる幅を求めるのに使う。 */
  naturalWidth: number;
  naturalHeight: number;
}

export const initialWindowState: WindowViewState = {
  toggleDisabled: true, chooseDisabled: false, removeDisabled: true, fitDisabled: true, transparencyDisabled: true,
  xDisabled: true, yDisabled: true, centerDisabled: true, previewHidden: true, previewSrc: null, movable: false,
  xText: "50%", yText: "50%", transparencyText: "20%",
  status: "", statusHidden: true, failed: false, backgroundStatus: "", backgroundStatusHidden: true,
  enabled: true, fit: "cover", x: 50, y: 50, transparency: 20, naturalWidth: 0, naturalHeight: 0,
};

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
  enabled: boolean;
  /** 画像が描かれていて、位置の余白を測れるか。 */
  measurable: boolean;
  /** 横・縦に余白（contain）か切り抜き（cover）があって、位置を動かせるか。 */
  movableX: boolean;
  movableY: boolean;
}

/** 読み込み・画像の有無・表示の有無・余白から、壁紙の各操作を押せるかを決める。 */
export function wallpaperControls({ loading, hasImage, enabled, measurable, movableX, movableY }: ControlInput) {
  const unavailable = loading || !hasImage;
  const ready = !unavailable && enabled && measurable;
  const xDisabled = !ready || !movableX, yDisabled = !ready || !movableY;
  const centerDisabled = xDisabled && yDisabled;
  return {
    chooseDisabled: loading,
    removeDisabled: unavailable,
    toggleDisabled: unavailable,
    fitDisabled: unavailable || !enabled,
    transparencyDisabled: unavailable || !enabled,
    xDisabled, yDisabled, centerDisabled,
    previewHidden: !hasImage,
    movable: !centerDisabled,
  };
}
