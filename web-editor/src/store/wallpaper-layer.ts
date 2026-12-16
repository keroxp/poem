import { createStore } from "poetic";

export interface WallpaperLayerState {
  front: 0 | 1;
  slot0Src: string | null;
  slot0Hidden: boolean;
  slot0Front: boolean;
  slot0Fading: boolean;
  slot1Src: string | null;
  slot1Hidden: boolean;
  slot1Front: boolean;
  slot1Fading: boolean;
}

const initial: WallpaperLayerState = {
  front: 0,
  slot0Src: null,
  slot0Hidden: true,
  slot0Front: true,
  slot0Fading: false,
  slot1Src: null,
  slot1Hidden: true,
  slot1Front: false,
  slot1Fading: false,
};

/** 壁紙の表示層（2層ダブルバッファ）。画像切替時は背面と前面を重ねてクロスフェードする。 */
export const wallpaperLayerStore = createStore({
  initial,
  actions: {
    sync: (state, next: Partial<WallpaperLayerState>) => {
      for (const key of Object.keys(next) as (keyof WallpaperLayerState)[]) {
        if (state[key] !== next[key]) return { ...state, ...next };
      }
      return state;
    },
  },
});

export interface WallpaperLayerMeasurement {
  width: number;
  height: number;
  naturalWidth: number;
  naturalHeight: number;
  complete: boolean;
}

/** 表示層の実寸。現在前面にある img の寸法を WallpaperLayer が接続時に入れる。 */
export const wallpaperLayerAccess: { measure(): WallpaperLayerMeasurement } = {
  measure: () => ({ width: 0, height: 0, naturalWidth: 0, naturalHeight: 0, complete: false }),
};
