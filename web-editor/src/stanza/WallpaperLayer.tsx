import { defineDerived, defineRef, defineStore, html, type StanzaDefinition } from "poetic";
import { wallpaperLayerAccess, wallpaperLayerStore } from "@/store/wallpaper-layer.ts";

/** 壁紙の画像。画面の背面に敷き、位置と拡大は <html> の CSS 変数(--wallpaper-*)で決まる。 */
export const WallpaperLayer = (): StanzaDefinition => {
  const layer = defineStore(wallpaperLayerStore);
  const view = defineDerived(layer, state => ({ src: state.src, hidden: state.hidden }));
  const image = defineRef("img");
  return {
    view: html(<img class="wallpaper-layer" alt="" aria-hidden="true" src={view.bind.src} hidden={view.bind.hidden} ref={image} />),
    connect: ({ use, unsafeElement }) => {
      // 寸法は読むだけ。
      const element = unsafeElement(use(image)) as HTMLImageElement;
      wallpaperLayerAccess.measure = () => ({
        width: element.clientWidth, height: element.clientHeight,
        naturalWidth: element.naturalWidth, naturalHeight: element.naturalHeight, complete: element.complete,
      });
    },
  };
};
