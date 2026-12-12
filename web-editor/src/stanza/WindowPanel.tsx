import { defineCommand, defineRef, defineState, defineStore, html, type Props, type StanzaDefinition } from "poetic";
import { onFile } from "./file-input.ts";
import { windowCommands } from "@/settings-commands.ts";
import type { BackgroundSettings } from "@/background.ts";
import { wallpaperExtensions, type WallpaperSettings } from "@/wallpaper.ts";
import { draggedPosition, positionGap } from "@/window-view.ts";
import { windowStore } from "@/store/window.ts";

const wallpaperTypes = wallpaperExtensions.map(extension => `.${extension}`).join(",");

/** 設定の「ウィンドウ」タブ。壁紙と背景の設定の保存は、props で受け取る wallpaper.ts と background.ts が持つ。 */
export const WindowPanel = (props: Props<{
  hidden: boolean;
  wallpaper: WallpaperSettings;
  background: BackgroundSettings;
}>): StanzaDefinition => {
  const panel = defineStore(windowStore);
  const fileInput = defineRef("input");
  const remove = defineCommand(windowCommands.remove);
  const center = defineCommand(windowCommands.center);
  const [drag, dragActions] = defineState({ dragging: false }, { set: (_, dragging: boolean) => ({ dragging }) });
  const toggle = defineRef("input");
  const transparency = defineRef("input");
  const fit = defineRef("select");
  const x = defineRef("input");
  const y = defineRef("input");
  const preview = defineRef("img");
  return {
    view: html(
      <div class="settings-layout settings-window" role="tabpanel" id="settings-panel-window" aria-labelledby="settings-tab-window"
        data-settings-panel="window" hidden={props.bind.hidden}>
        <div class="settings-fields">
          <fieldset class="wallpaper-settings"><legend>壁紙</legend>
            <label class="wallpaper-toggle">
              <input ref={toggle} type="checkbox" disabled={panel.bind.toggleDisabled} />壁紙を表示する
            </label>
            <label class="file-button">画像を選択…
              <input ref={fileInput} type="file" accept={wallpaperTypes} disabled={panel.bind.chooseDisabled} />
            </label>
            <div class="wallpaper-options">
              <button type="button" disabled={panel.bind.removeDisabled} onClick={remove.send}>壁紙を削除</button>
              <label>透明度 <output>{panel.bind.transparencyText}</output>
                <input ref={transparency} type="range" min="0" max="100" step="1" disabled={panel.bind.transparencyDisabled} />
              </label>
              <p role="status" hidden={panel.bind.backgroundStatusHidden}>{panel.bind.backgroundStatus}</p>
              <label>表示方法
                <select ref={fit} disabled={panel.bind.fitDisabled}>
                  <option value="cover">画面いっぱいに広げる</option>
                  <option value="contain">画像全体を表示</option>
                </select>
              </label>
              <label>横位置 <output>{panel.bind.xText}</output>
                <input ref={x} type="range" min="0" max="100" step="1" disabled={panel.bind.xDisabled} />
              </label>
              <label>縦位置 <output>{panel.bind.yText}</output>
                <input ref={y} type="range" min="0" max="100" step="1" disabled={panel.bind.yDisabled} />
              </label>
              <button type="button" disabled={panel.bind.centerDisabled} onClick={center.send}>位置を中央に戻す</button>
            </div>
            <p data-failed={panel.bind.failed} role="status" hidden={panel.bind.statusHidden}>{panel.bind.status}</p>
          </fieldset>
        </div>
        <div class="wallpaper-position-preview">
          <img ref={preview} class="wallpaper-preview" src={panel.bind.previewSrc} alt="壁紙の位置プレビュー" draggable="false"
            hidden={panel.bind.previewHidden} data-movable={panel.bind.movable} data-dragging={drag.bind.dragging} />
          <p>画像をドラッグして位置を調整</p>
        </div>
      </div>,
    ),
    connect: ({ use, signal }) => {
      // 入力欄の値は欄が持つので、状態が変わるたびに書き戻す。
      function write() {
        const state = use(panel).get();
        use(toggle).checked = state.enabled;
        use(transparency).value = String(state.transparency);
        use(fit).value = state.fit;
        use(x).value = String(state.x);
        use(y).value = String(state.y);
      }
      use(panel).subscribe(write, { signal });
      write();

      onFile(use(fileInput), signal, file => use(props).wallpaper.choose(file));
      use(remove).handle(() => { void use(props).wallpaper.remove().catch(console.error); }, { signal });
      use(center).handle(() => use(props).wallpaper.center(), { signal });
      use(toggle).addEventListener("change", () => use(props).wallpaper.setEnabled(use(toggle).checked), { signal });
      use(transparency).addEventListener("input", () => use(props).background.setTransparency(Number(use(transparency).value)), { signal });
      use(fit).addEventListener("change", () => use(props).wallpaper.setFit(use(fit).value), { signal });
      use(x).addEventListener("input", () => use(props).wallpaper.setX(Number(use(x).value)), { signal });
      use(y).addEventListener("input", () => use(props).wallpaper.setY(Number(use(y).value)), { signal });

      // プレビューをドラッグして位置を動かす。余白のある向きだけ動く。
      let gesture: { id: number; x: number; y: number; startX: number; startY: number; gapX: number; gapY: number } | null = null;
      const finish = (event: PointerEvent) => {
        if (!gesture || gesture.id !== event.pointerId) return;
        gesture = null;
        use(dragActions).set(false);
        if (use(preview).hasPointerCapture(event.pointerId)) use(preview).releasePointerCapture(event.pointerId);
        use(props).wallpaper.commitPosition();
      };
      use(preview).addEventListener("pointerdown", event => {
        const state = use(panel).get();
        if (event.button !== 0 || state.centerDisabled) return;
        const gap = positionGap(state.fit, use(preview).getBoundingClientRect(), { width: state.naturalWidth, height: state.naturalHeight });
        gesture = {
          id: event.pointerId, x: event.clientX, y: event.clientY, startX: state.x, startY: state.y,
          gapX: state.xDisabled ? 0 : gap.x, gapY: state.yDisabled ? 0 : gap.y,
        };
        use(preview).setPointerCapture(event.pointerId);
        use(dragActions).set(true);
        event.preventDefault();
      }, { signal });
      use(preview).addEventListener("pointermove", event => {
        if (!gesture || gesture.id !== event.pointerId) return;
        use(props).wallpaper.previewPosition(
          draggedPosition(gesture.startX, event.clientX - gesture.x, gesture.gapX),
          draggedPosition(gesture.startY, event.clientY - gesture.y, gesture.gapY));
      }, { signal });
      use(preview).addEventListener("pointerup", finish, { signal });
      use(preview).addEventListener("pointercancel", finish, { signal });
      use(preview).addEventListener("lostpointercapture", finish, { signal });
    },
  };
};
