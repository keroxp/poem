import { defineContext, defineHandler, defineRef, defineState, html, type StanzaDefinition } from "poetic";
import { settingsContext } from "@/settings-tabs.ts";
import { icon } from "./icon.ts";
import { SettingsTabs } from "./SettingsTabs.tsx";

export const SettingsDialog = (): StanzaDefinition => {
  const ctx = defineContext(settingsContext);
  const dialog = defineRef("dialog");
  const closeButton = defineRef("button");
  const [state, actions] = defineState({ shown: false, pressedBackdrop: false }, {
    show: s => ({ ...s, shown: true }),
    press: (s, pressedBackdrop: boolean) => ({ ...s, pressedBackdrop }),
  });
  // ダイアログは余白なしなので、target がダイアログ自身のクリックは backdrop へのクリックになる。
  // 中で押して外で離すドラッグ(テキスト選択など)で閉じないよう、押した位置も backdrop のときだけ閉じる。
  // 枠線(border)の上も target はダイアログ自身になるので、ダイアログの外側の座標かどうかも見る。
  const outside = (box: DOMRect, event: MouseEvent) =>
    event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
  const press = defineHandler<PointerEvent>(({ use }, event) => {
    use(actions).press(event.target instanceof HTMLDialogElement && outside(use(dialog).getBoundingClientRect(), event));
  });
  const click = defineHandler<MouseEvent>(({ use }, event) => {
    if (event.target instanceof HTMLDialogElement && use(state).get().pressedBackdrop && outside(use(dialog).getBoundingClientRect(), event)) use(dialog).close();
    use(actions).press(false);
  });
  const close = defineHandler(({ use }) => use(dialog).close());
  const closed = defineHandler(({ use }) => use(ctx).closed());
  return {
    view: html(
      <dialog class="app-dialog" id="editor-settings" aria-labelledby="editor-settings-title" ref={dialog}
        onPointerDown={press} onClick={click} onClose={closed}>
        <header>
          <h2 id="editor-settings-title">設定</h2>
          <button type="button" class="panel-header-button bar-button" data-close-settings="" title="閉じる" aria-label="閉じる" ref={closeButton} onClick={close}>{icon("close")}</button>
        </header>
        <datalist id="editor-font-suggestions">
          <option value="Hiragino Sans"></option><option value="Yu Gothic"></option>
          <option value="Noto Sans CJK JP"></option><option value="Georgia"></option>
          <option value="Menlo"></option><option value="Consolas"></option>
        </datalist>
        <SettingsTabs present={state.bind.shown} />
      </dialog>,
    ),
    connect: ({ use }) => {
      use(ctx).registerShow(() => {
        // 初回は設定画面を載せてから開く。中身のない枠を見せない。
        use(actions).show();
        use(dialog).showModal();
        use(closeButton).focus();
      });
    },
  };
};
