// バーのボタンから開く、1つを選ぶメニュー(道具の場所の変更・見出しの段階など)。
// 描画・位置・開閉・キー操作は RadioMenu スタンザ。ここは開閉の要求と、選択の処理を受け持つ。
import { radioMenuHooks, radioMenuStore, type MenuAnchor } from "./store/radio-menu.ts";

export interface RadioMenuItem<T> { value: T; label: string }
export interface RadioMenuOptions<T> {
  items: RadioMenuItem<T>[];
  current: T | undefined;
  select(value: T): void;
  /** 呼び出し側が aria-expanded を更新するための開閉通知。 */
  expanded(open: boolean): void;
  /** メニューのどちらの端をボタンにそろえるか。既定は end(右端)。 */
  align?: "start" | "end";
}

export function createRadioMenu() {
  let setExpanded: ((open: boolean) => void) | undefined;

  function close() {
    const notify = setExpanded;
    setExpanded = undefined;
    radioMenuHooks.owner = null;
    radioMenuHooks.pick = () => {};
    radioMenuStore.actions.hide();
    // 呼び出し側の通知が失敗しても、メニューの後始末は済ませておく。
    notify?.(false);
  }
  radioMenuHooks.close = close;

  function open<T>(button: MenuAnchor, { items, current, select, expanded, align = "end" }: RadioMenuOptions<T>) {
    close();
    radioMenuHooks.owner = button;
    setExpanded = expanded;
    setExpanded(true);
    radioMenuHooks.pick = key => {
      close();
      select(items[Number(key)]!.value);
    };
    const box = button.getBoundingClientRect();
    radioMenuStore.actions.show({
      rows: items.map(({ label }, index) => ({ key: String(index), label, checked: current === items[index]!.value })),
      anchor: { left: box.left, right: box.right, top: box.top, bottom: box.bottom, align },
    });
  }

  // 同じボタンをもう一度押したら閉じる。
  function toggle<T>(button: MenuAnchor, options: RadioMenuOptions<T>) {
    if (radioMenuHooks.owner === button) close();
    else open(button, options);
  }

  return { open, close, toggle };
}

let shared: ReturnType<typeof createRadioMenu> | undefined;
/** アプリで共有するメニュー。同時に開くメニューは1つだけ。 */
export const radioMenu = () => shared ??= createRadioMenu();
