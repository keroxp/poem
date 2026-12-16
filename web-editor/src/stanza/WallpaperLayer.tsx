import { defineRef, defineStore, html, type StanzaDefinition } from "poetic";
import { wallpaperLayerAccess, wallpaperLayerStore } from "@/store/wallpaper-layer.ts";

/** 壁紙の画像（2層ダブルバッファ）。位置と拡大は <html> の CSS 変数(--wallpaper-slot*-*)で決まる。 */
export const WallpaperLayer = (): StanzaDefinition => {
  const layer = defineStore(wallpaperLayerStore);
  const slot0 = defineRef("img");
  const slot1 = defineRef("img");
  return {
    view: html(
      <div class="wallpaper-layers" aria-hidden="true">
        <img class="wallpaper-layer" data-layer="0" alt="" aria-hidden="true"
          src={layer.bind.slot0Src} hidden={layer.bind.slot0Hidden}
          data-front={layer.bind.slot0Front} data-fading={layer.bind.slot0Fading} ref={slot0} />
        <img class="wallpaper-layer" data-layer="1" alt="" aria-hidden="true"
          src={layer.bind.slot1Src} hidden={layer.bind.slot1Hidden}
          data-front={layer.bind.slot1Front} data-fading={layer.bind.slot1Fading} ref={slot1} />
      </div>,
    ),
    connect: ({ use, unsafeElement }) => {
      const img0 = unsafeElement(use(slot0)) as HTMLImageElement;
      const img1 = unsafeElement(use(slot1)) as HTMLImageElement;
      wallpaperLayerAccess.measure = () => {
        const element = use(layer).get().front === 0 ? img0 : img1;
        return {
          width: element.clientWidth, height: element.clientHeight,
          naturalWidth: element.naturalWidth, naturalHeight: element.naturalHeight, complete: element.complete,
        };
      };
    },
  };
};
