import { createStore } from "poetic";

/** 壁紙の表示層。画像の URL と、見せるかどうか。大きな data URL は CSS の値の上限に触れるため、img として表示する。 */
export const wallpaperLayerStore = createStore({
  initial: { src: null as string | null, hidden: true },
  actions: {
    src: (state, src: string | null) => state.src === src ? state : { ...state, src },
    hidden: (state, hidden: boolean) => state.hidden === hidden ? state : { ...state, hidden },
  },
});

/** 表示層の実寸。img の取っ手では読めない値なので、WallpaperLayer が接続時に入れる。 */
export const wallpaperLayerAccess: { measure(): { width: number; height: number; naturalWidth: number; naturalHeight: number; complete: boolean } } = {
  measure: () => ({ width: 0, height: 0, naturalWidth: 0, naturalHeight: 0, complete: false }),
};
