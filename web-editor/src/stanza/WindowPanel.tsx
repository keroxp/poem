import { defineCommand, defineDerived, defineHandler, defineRef, defineState, defineStore, html, type Props, type StanzaDefinition } from "poetic";
import { readFileInput } from "./file-input.ts";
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
  const chooseWallpaper = defineHandler(({ use }) => readFileInput(use(fileInput), file => use(props).wallpaper.choose(file)));
  const remove = defineCommand(windowCommands.remove);
  const center = defineCommand(windowCommands.center);
  const toggle = defineRef("input");
  const transparency = defineRef("input");
  const fit = defineRef("select");
  const x = defineRef("input");
  const y = defineRef("input");
  const preview = defineRef("img");
  const setToggle = defineHandler(({ use }) => use(props).wallpaper.setEnabled(use(toggle).checked));
  const setTransparency = defineHandler(({ use }) => use(props).background.setTransparency(Number(use(transparency).value)));
  const setFit = defineHandler(({ use }) => use(props).wallpaper.setFit(use(fit).value));
  const setX = defineHandler(({ use }) => use(props).wallpaper.setX(Number(use(x).value)));
  const setY = defineHandler(({ use }) => use(props).wallpaper.setY(Number(use(y).value)));

  // プレビューをドラッグして位置を動かす。余白のある向きだけ動く。
  type Gesture = { id: number; x: number; y: number; startX: number; startY: number; gapX: number; gapY: number };
  const [pointer, actions] = defineState({ gesture: null as Gesture | null }, {
    set: (_, gesture: Gesture | null) => ({ gesture }),
  });
  const drag = defineDerived(pointer, state => ({ dragging: state.gesture !== null }));
  const finish = defineHandler<PointerEvent>(({ use }, event) => {
    const { gesture } = use(pointer).get();
    if (!gesture || gesture.id !== event.pointerId) return;
    use(actions).set(null);
    if (use(preview).hasPointerCapture(event.pointerId)) use(preview).releasePointerCapture(event.pointerId);
    use(props).wallpaper.commitPosition();
  });
  const start = defineHandler<PointerEvent>(({ use }, event) => {
    const state = use(panel).get();
    if (event.button !== 0 || state.centerDisabled) return;
    const gap = positionGap(state.fit, use(preview).getBoundingClientRect(), { width: state.naturalWidth, height: state.naturalHeight });
    use(actions).set({
      id: event.pointerId, x: event.clientX, y: event.clientY, startX: state.x, startY: state.y,
      gapX: state.xDisabled ? 0 : gap.x, gapY: state.yDisabled ? 0 : gap.y,
    });
    use(preview).setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  const move = defineHandler<PointerEvent>(({ use }, event) => {
    const { gesture } = use(pointer).get();
    if (!gesture || gesture.id !== event.pointerId) return;
    use(props).wallpaper.previewPosition(
      draggedPosition(gesture.startX, event.clientX - gesture.x, gesture.gapX),
      draggedPosition(gesture.startY, event.clientY - gesture.y, gesture.gapY));
  });
  return {
    view: html(
      <div class="settings-layout settings-window" role="tabpanel" id="settings-panel-window" aria-labelledby="settings-tab-window"
        data-settings-panel="window" hidden={props.bind.hidden}>
        <div class="settings-fields">
          <fieldset class="wallpaper-settings"><legend>壁紙</legend>
            <label class="wallpaper-toggle">
              <input ref={toggle} onChange={setToggle} type="checkbox" disabled={panel.bind.toggleDisabled} />壁紙を表示する
            </label>
            <label class="file-button">画像を選択…
              <input ref={fileInput} onChange={chooseWallpaper} type="file" accept={wallpaperTypes} disabled={panel.bind.chooseDisabled} />
            </label>
            <div class="wallpaper-options">
              <button type="button" disabled={panel.bind.removeDisabled} onClick={remove.send}>壁紙を削除</button>
              <label>透明度 <output>{panel.bind.transparencyText}</output>
                <input ref={transparency} onInput={setTransparency} type="range" min="0" max="100" step="1" disabled={panel.bind.transparencyDisabled} />
              </label>
              <p role="status" hidden={panel.bind.backgroundStatusHidden}>{panel.bind.backgroundStatus}</p>
              <label>表示方法
                <select ref={fit} onChange={setFit} disabled={panel.bind.fitDisabled}>
                  <option value="cover">画面いっぱいに広げる</option>
                  <option value="contain">画像全体を表示</option>
                </select>
              </label>
              <label>横位置 <output>{panel.bind.xText}</output>
                <input ref={x} onInput={setX} type="range" min="0" max="100" step="1" disabled={panel.bind.xDisabled} />
              </label>
              <label>縦位置 <output>{panel.bind.yText}</output>
                <input ref={y} onInput={setY} type="range" min="0" max="100" step="1" disabled={panel.bind.yDisabled} />
              </label>
              <button type="button" disabled={panel.bind.centerDisabled} onClick={center.send}>位置を中央に戻す</button>
            </div>
            <p data-failed={panel.bind.failed} role="status" hidden={panel.bind.statusHidden}>{panel.bind.status}</p>
          </fieldset>
        </div>
        <div class="wallpaper-position-preview">
          <img ref={preview} onPointerDown={start} onPointerMove={move} onPointerUp={finish}
            onPointerCancel={finish} onLostPointerCapture={finish}
            class="wallpaper-preview" src={panel.bind.previewSrc} alt="壁紙の位置プレビュー" draggable="false"
            hidden={panel.bind.previewHidden} data-movable={panel.bind.movable} data-dragging={drag.bind.dragging} />
          <p>画像をドラッグして位置を調整</p>
        </div>
      </div>,
    ),
    connect: ({ use, signal }) => {
      // defineInitial は初期値だけを設定する。操作後の値は参照経由で差分だけを反映する。
      function writeValue(field: { value: string }, value: string | number) {
        const text = String(value);
        if (field.value !== text) field.value = text;
      }
      function write() {
        const state = use(panel).get();
        if (use(toggle).checked !== state.enabled) use(toggle).checked = state.enabled;
        writeValue(use(transparency), state.transparency);
        writeValue(use(fit), state.fit);
        writeValue(use(x), state.x);
        writeValue(use(y), state.y);
      }
      use(panel).subscribe(write, { signal });
      write();

      use(remove).handle(() => { void use(props).wallpaper.remove().catch(console.error); }, { signal });
      use(center).handle(() => use(props).wallpaper.center(), { signal });
    },
  };
};
