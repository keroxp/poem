import { defineCommand, defineDerived, defineEach, defineHandler, defineRef, defineState, defineStore, html, type Props, type StanzaDefinition } from "poetic";
import { readFileInputs } from "./file-input.ts";
import { icon } from "./icon.ts";
import { windowCommands } from "@/settings-commands.ts";
import type { BackgroundSettings } from "@/background.ts";
import { wallpaperExtensions, type WallpaperSettings } from "@/wallpaper.ts";
import { draggedPosition, positionGap, type SlideshowOrder, type SlideshowUnit } from "@/window-view.ts";
import { windowStore } from "@/store/window.ts";

const wallpaperTypes = wallpaperExtensions.map(extension => `.${extension}`).join(",");
const dragType = "application/x-poem-wallpaper";

/** 設定の「ウィンドウ」タブ。壁紙と背景の設定の保存は、props で受け取る wallpaper.ts と background.ts が持つ。 */
export const WindowPanel = (props: Props<{
  hidden: boolean;
  wallpaper: WallpaperSettings;
  background: BackgroundSettings;
}>): StanzaDefinition => {
  const panel = defineStore(windowStore);
  const fileInput = defineRef("input");
  const gallery = defineRef("div");
  const chooseWallpapers = defineHandler(({ use }) => readFileInputs(use(fileInput), files => use(props).wallpaper.addFiles(files)));
  const selectItem = defineCommand(windowCommands.select);
  const prev = defineCommand(windowCommands.prev);
  const next = defineCommand(windowCommands.next);
  const remove = defineCommand(windowCommands.remove);
  const center = defineCommand(windowCommands.center);
  const toggle = defineRef("input");
  const transparency = defineRef("input");
  const fit = defineRef("select");
  const x = defineRef("input");
  const y = defineRef("input");
  const preview = defineRef("img");
  const slideshowEnabled = defineRef("input");
  const slideshowInterval = defineRef("input");
  const slideshowUnit = defineRef("select");
  const slideshowOrder = defineRef("select");
  const setToggle = defineHandler(({ use }) => use(props).wallpaper.setEnabled(use(toggle).checked));
  const setTransparency = defineHandler(({ use }) => use(props).background.setTransparency(Number(use(transparency).value)));
  const setFit = defineHandler(({ use }) => use(props).wallpaper.setFit(use(fit).value));
  const setX = defineHandler(({ use }) => use(props).wallpaper.setX(Number(use(x).value)));
  const setY = defineHandler(({ use }) => use(props).wallpaper.setY(Number(use(y).value)));
  const setSlideshowEnabled = defineHandler(({ use }) => use(props).wallpaper.setSlideshowEnabled(use(slideshowEnabled).checked));
  const setSlideshowInterval = defineHandler(({ use }) => {
    const value = Number(use(slideshowInterval).value);
    if (Number.isFinite(value)) use(props).wallpaper.setSlideshowInterval(value);
  });
  const setSlideshowUnit = defineHandler(({ use }) => use(props).wallpaper.setSlideshowUnit(use(slideshowUnit).value as SlideshowUnit));
  const setSlideshowOrder = defineHandler(({ use }) => use(props).wallpaper.setSlideshowOrder(use(slideshowOrder).value as SlideshowOrder));

  const items = defineEach(panel, state => state.items, item => item.id);

  // サムネイルの並び替えドラッグと、外部画像ファイルのドロップ状態。
  const [dnd, dndActions] = defineState({ draggingId: null as string | null, fileDrop: false }, {
    start: (_, draggingId: string) => ({ draggingId, fileDrop: false }),
    fileDrop: (s, fileDrop: boolean) => s.fileDrop === fileDrop ? s : { ...s, fileDrop },
    clear: () => ({ draggingId: null, fileDrop: false }),
  });

  const afterOf = (rect: DOMRect, event: DragEvent) =>
    getComputedStyle(document.documentElement).direction === "rtl"
      ? event.clientX < rect.left + rect.width / 2
      : event.clientX > rect.left + rect.width / 2;

  const isFileDrag = (event: DragEvent) => Boolean(event.dataTransfer?.types.includes("Files"));

  const thumbContextMenu = defineHandler<MouseEvent>(({ use }, event) => {
    const key = use(items).keyOf(event);
    if (!key) return;
    event.preventDefault();
    event.stopPropagation();
    use(props).wallpaper.openItemMenu(key);
  });

  const thumbKeyDown = defineHandler<KeyboardEvent>(({ use }, event) => {
    if (event.key !== "Delete" && event.key !== "Backspace") return;
    const key = use(items).keyOf(event);
    if (!key) return;
    event.preventDefault();
    void use(props).wallpaper.remove(key).catch(console.error);
  });

  const thumbDragStart = defineHandler<DragEvent>(({ use }, event) => {
    const key = use(items).keyOf(event);
    if (!key || !event.dataTransfer) return;
    event.dataTransfer.setData(dragType, key);
    event.dataTransfer.effectAllowed = "move";
    use(dndActions).start(key);
    use(panel).actions.drag({ draggingId: key, dropTarget: null, dropAfter: false });
  });

  const thumbDragOver = defineHandler<DragEvent>(({ use }, event) => {
    const draggingId = use(dnd).get().draggingId;
    if (!draggingId) return;
    const key = use(items).keyOf(event);
    if (!key) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    const element = use(items).element(key);
    if (!element) return;
    use(panel).actions.drag({ draggingId, dropTarget: key, dropAfter: afterOf(element.getBoundingClientRect(), event) });
  });

  const thumbDrop = defineHandler<DragEvent>(({ use }, event) => {
    const draggingId = use(dnd).get().draggingId;
    if (!draggingId) return;
    const key = use(items).keyOf(event);
    if (!key) return;
    event.preventDefault();
    event.stopPropagation();
    const element = use(items).element(key);
    const after = element ? afterOf(element.getBoundingClientRect(), event) : false;
    use(dndActions).clear();
    use(panel).actions.drag({ draggingId: null, dropTarget: null, dropAfter: false });
    void use(props).wallpaper.reorder(draggingId, key, after).catch(console.error);
  });

  const thumbDragEnd = defineHandler(({ use }) => {
    use(dndActions).clear();
    use(panel).actions.drag({ draggingId: null, dropTarget: null, dropAfter: false });
  });

  const listDragOver = defineHandler<DragEvent>(({ use }, event) => {
    if (use(dnd).get().draggingId) {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      return;
    }
    if (!isFileDrag(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    use(dndActions).fileDrop(true);
  });

  const listDragLeave = defineHandler<DragEvent>(({ use }, event) => {
    if (use(gallery).contains(event.relatedTarget)) return;
    if (use(dnd).get().fileDrop) use(dndActions).fileDrop(false);
  });

  const listDrop = defineHandler<DragEvent>(({ use }, event) => {
    if (use(dnd).get().draggingId) {
      event.preventDefault();
      use(dndActions).clear();
      use(panel).actions.drag({ draggingId: null, dropTarget: null, dropAfter: false });
      return;
    }
    if (!isFileDrag(event)) return;
    event.preventDefault();
    use(dndActions).fileDrop(false);
    const files = event.dataTransfer?.files ? Array.from(event.dataTransfer.files) : [];
    if (files.length) void use(props).wallpaper.addFiles(files).catch(console.error);
  });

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
        data-settings-panel="window" aria-busy={panel.bind.chooseDisabled} hidden={props.bind.hidden}>
        <div class="settings-fields">
          <fieldset class="wallpaper-settings"><legend>壁紙</legend>
            <div class="wallpaper-header">
              <label class="wallpaper-toggle">
                <input ref={toggle} onChange={setToggle} type="checkbox" disabled={panel.bind.toggleDisabled} />壁紙を表示する
              </label>
              <span class="wallpaper-count" hidden={panel.bind.countHidden}>{panel.bind.countText}</span>
            </div>
            <div ref={gallery} class="wallpaper-list" role="group" aria-label="登録済みの壁紙"
              data-file-drop={dnd.bind.fileDrop} onDragOver={listDragOver} onDragLeave={listDragLeave} onDrop={listDrop}>
              <div class="wallpaper-items">
                {items.map(item => (
                  <button type="button" class="wallpaper-thumb" draggable="true" data-wallpaper-id={item.bind.id}
                    aria-current={item.bind.current} data-dragging={item.bind.dragging} data-drop={item.bind.drop}
                    title={item.bind.label} aria-label={item.bind.label}
                    onClick={selectItem.send.with({ id: item.bind.id })}
                    onContextMenu={thumbContextMenu} onKeyDown={thumbKeyDown}
                    onDragStart={thumbDragStart} onDragOver={thumbDragOver} onDrop={thumbDrop} onDragEnd={thumbDragEnd}>
                    <img src={item.bind.src} alt="" draggable="false" />
                  </button>
                ))}
              </div>
              <label class="wallpaper-add" data-empty={panel.bind.empty}>
                <input ref={fileInput} onChange={chooseWallpapers} type="file" accept={wallpaperTypes} multiple disabled={panel.bind.chooseDisabled} />
                {icon("plus")}
                <span hidden={panel.bind.empty}>追加</span>
                <span hidden={panel.bind.empty.not()}>画像を追加、またはここにドロップ</span>
              </label>
            </div>
            <p class="wallpaper-hint" hidden={panel.bind.hintHidden}>ドラッグで順番を変更・右クリックで削除できます。</p>
            <div class="wallpaper-options" hidden={panel.bind.previewHidden}>
              <label>表示方法
                <select ref={fit} onChange={setFit} disabled={panel.bind.fitDisabled}>
                  <option value="cover">画面いっぱいに広げる</option>
                  <option value="contain">画像全体を表示</option>
                </select>
              </label>
              <div class="wallpaper-position">
                <span>位置</span>
                <button type="button" aria-label="位置を中央に戻す" disabled={panel.bind.centerDisabled} onClick={center.send}>中央に戻す</button>
              </div>
              <details>
                <summary>{icon("chevronRight")}透明度と位置の微調整</summary>
                <label>透明度
                  <input ref={transparency} onInput={setTransparency} type="range" min="0" max="100" step="1"
                    aria-valuetext={panel.bind.transparencyText} disabled={panel.bind.transparencyDisabled} />
                  <span aria-hidden="true">{panel.bind.transparencyText}</span>
                </label>
                <label>横位置
                  <input ref={x} onInput={setX} type="range" min="0" max="100" step="1"
                    aria-valuetext={panel.bind.xText} disabled={panel.bind.xDisabled} />
                  <span aria-hidden="true">{panel.bind.xText}</span>
                </label>
                <label>縦位置
                  <input ref={y} onInput={setY} type="range" min="0" max="100" step="1"
                    aria-valuetext={panel.bind.yText} disabled={panel.bind.yDisabled} />
                  <span aria-hidden="true">{panel.bind.yText}</span>
                </label>
              </details>
              <p role="status" hidden={panel.bind.backgroundStatusHidden}>{panel.bind.backgroundStatus}</p>
            </div>
            <p data-failed={panel.bind.failed} role="status" hidden={panel.bind.statusHidden}>{panel.bind.status}</p>
          </fieldset>
          <fieldset class="slideshow-settings"><legend>スライドショー</legend>
            <label class="wallpaper-toggle">
              <input ref={slideshowEnabled} onChange={setSlideshowEnabled} type="checkbox" disabled={panel.bind.slideshowDisabled} />自動で切り替える
            </label>
            <label>切り替え間隔
              <span class="slideshow-interval">
                <input ref={slideshowInterval} onChange={setSlideshowInterval} type="number"
                  min={panel.bind.slideshowIntervalMin} max={panel.bind.slideshowIntervalMax} step="1"
                  aria-label="切り替え間隔の数値" disabled={panel.bind.slideshowFieldsDisabled} />
                <select ref={slideshowUnit} onChange={setSlideshowUnit} aria-label="切り替え間隔の単位" disabled={panel.bind.slideshowFieldsDisabled}>
                  <option value="seconds">秒</option>
                  <option value="minutes">分</option>
                </select>
              </span>
            </label>
            <label>順番
              <select ref={slideshowOrder} onChange={setSlideshowOrder} disabled={panel.bind.slideshowFieldsDisabled}>
                <option value="sequential">登録順</option>
                <option value="random">ランダム</option>
              </select>
            </label>
          </fieldset>
        </div>
        <div class="wallpaper-position-preview">
          <img ref={preview} onPointerDown={start} onPointerMove={move} onPointerUp={finish}
            onPointerCancel={finish} onLostPointerCapture={finish}
            class="wallpaper-preview" src={panel.bind.previewSrc} alt="壁紙の位置プレビュー" draggable="false"
            hidden={panel.bind.previewHidden} data-movable={panel.bind.movable} data-dragging={drag.bind.dragging} />
          <div class="wallpaper-preview-bar" hidden={panel.bind.previewHidden}>
            <span class="wallpaper-preview-label" title={panel.bind.activeLabel}>{panel.bind.activeLabel}</span>
            <div class="wallpaper-preview-nav">
              <button type="button" class="icon-button bar-button" title="前の壁紙" aria-label="前の壁紙"
                disabled={panel.bind.prevNextDisabled} onClick={prev.send}>{icon("chevronLeft")}</button>
              <button type="button" class="icon-button bar-button" title="次の壁紙" aria-label="次の壁紙"
                disabled={panel.bind.prevNextDisabled} onClick={next.send}>{icon("chevronRight")}</button>
              <button type="button" class="icon-button bar-button wallpaper-remove-button" title="この壁紙を削除" aria-label="この壁紙を削除"
                disabled={panel.bind.removeDisabled} onClick={remove.send}>{icon("trash")}</button>
            </div>
          </div>
          <p hidden={panel.bind.movable.not()}>画像をドラッグして位置を調整</p>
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
        if (use(slideshowEnabled).checked !== state.slideshowEnabled) use(slideshowEnabled).checked = state.slideshowEnabled;
        writeValue(use(slideshowInterval), state.slideshowInterval);
        writeValue(use(slideshowUnit), state.slideshowUnit);
        writeValue(use(slideshowOrder), state.slideshowOrder);
      }
      use(panel).subscribe(write, { signal });
      write();

      use(selectItem).handle(({ id }) => { void use(props).wallpaper.select(id).catch(console.error); }, { signal });
      use(prev).handle(() => { void use(props).wallpaper.prev().catch(console.error); }, { signal });
      use(next).handle(() => { void use(props).wallpaper.next().catch(console.error); }, { signal });
      use(remove).handle(() => { void use(props).wallpaper.remove().catch(console.error); }, { signal });
      use(center).handle(() => use(props).wallpaper.center(), { signal });
    },
  };
};
