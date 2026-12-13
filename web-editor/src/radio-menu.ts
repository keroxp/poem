// バーのボタンから開く、1つを選ぶメニュー(道具の場所の変更・見出しの段階など)。
// メニューは .tool-menu.list-view の1つの要素を使い回し、選択中の項目にチェックを付ける。
// 項目の描画は RadioMenu スタンザ（初回に遅延読み込み）、位置・開閉・キー操作はここで持つ。
// 外側のクリックと Escape で閉じ、↑↓ で項目を移る。

import { root } from "./poetic-root.ts";

export interface RadioMenuItem<T> { value: T; label: string }
export interface RadioMenuOptions<T> {
  items: RadioMenuItem<T>[];
  current: T | undefined;
  select(value: T): void;
  /** 呼び出し側が aria-expanded を描画する場合の開閉通知。 */
  expanded?(open: boolean): void;
  /** メニューのどちらの端をボタンにそろえるか。既定は end(右端)。 */
  align?: "start" | "end";
}

export function createRadioMenu() {
  const menu = document.createElement("div");
  menu.className = "tool-menu list-view";
  menu.setAttribute("role", "menu");
  menu.hidden = true;
  document.body.append(menu);
  let owner: HTMLElement | null = null;
  let setExpanded: ((open: boolean) => void) | undefined;
  let pick: (key: string) => void = () => {};
  let ready: Promise<typeof import("./store/radio-menu.ts")> | undefined;
  const load = () => ready ??= (async () => {
    const [{ RadioMenu }, store] = await Promise.all([
      import("./stanza/RadioMenu.tsx"), import("./store/radio-menu.ts"),
    ]);
    root.mount(RadioMenu, menu, { props: { pick: key => pick(key) } });
    return store;
  })().catch(error => {
    ready = undefined;
    throw error;
  });

  function close() {
    menu.hidden = true;
    setExpanded?.(false);
    setExpanded = undefined;
    owner = null;
    pick = () => {};
  }

  async function open<T>(button: HTMLElement, { items, current, select, expanded, align = "end" }: RadioMenuOptions<T>) {
    close();
    owner = button;
    setExpanded = expanded ?? (value => button.setAttribute("aria-expanded", String(value)));
    setExpanded(true);
    const { radioMenuStore } = await load().catch(error => {
      if (owner === button) close();
      throw error;
    });
    // 読み込み中に閉じられた、または別のボタンから開き直された。
    if (owner !== button) return;
    pick = key => {
      close();
      select(items[Number(key)]!.value);
    };
    radioMenuStore.actions.show(items.map(({ label }, index) => ({ key: String(index), label, checked: current === items[index]!.value })));
    menu.hidden = false;
    const box = button.getBoundingClientRect();
    const width = menu.offsetWidth;
    const left = align === "start" ? box.left : box.right - width;
    menu.style.left = Math.max(8, Math.min(innerWidth - width - 8, left)) + "px";
    const below = box.bottom + 4;
    menu.style.top = (below + menu.offsetHeight > innerHeight ? Math.max(8, box.top - 4 - menu.offsetHeight) : below) + "px";
    (menu.querySelector<HTMLElement>('[aria-checked="true"]') ?? menu.querySelector<HTMLElement>(".list-row"))?.focus();
  }

  // 同じボタンをもう一度押したら閉じる。
  function toggle<T>(button: HTMLElement, options: RadioMenuOptions<T>) {
    if (owner === button) close();
    else open(button, options);
  }

  document.addEventListener("pointerdown", event => {
    const target = event.target as Node;
    if (!menu.hidden && !menu.contains(target) && !owner?.contains(target)) close();
  }, true);
  document.addEventListener("keydown", event => {
    if (menu.hidden) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      owner?.focus();
      close();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const items = [...menu.querySelectorAll<HTMLElement>(".list-row")];
      const at = items.indexOf(document.activeElement as HTMLElement);
      items[(at + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]!.focus();
    }
  }, true);

  return { open, close, toggle, isOpenFor: (button: HTMLElement) => owner === button };
}

let shared: ReturnType<typeof createRadioMenu> | undefined;
/** アプリで共有するメニュー。同時に開くメニューは1つだけ。 */
export const radioMenu = () => shared ??= createRadioMenu();
