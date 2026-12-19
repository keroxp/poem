// 浮遊メニュー(RadioMenu・DevMenu)の開閉の共通処理。
// メニューは <dialog> を showModal() で開き、モーダルの設定画面の上でも操作でき、他の面より前に出る。
// 外側のクリックと Esc はここで受け、閉じる判断は呼び出し側(dismiss)に任せる。

/** poetic の DialogHandle と HTMLDialogElement のどちらも渡せる、メニューに必要な操作。 */
export interface MenuDialog {
  readonly open: boolean;
  showModal(): void;
  close(): void;
  getBoundingClientRect(): DOMRect;
  addEventListener(type: string, listener: (event: Event) => void, options: { signal: AbortSignal }): void;
}

/** 要素の矩形の外側か。<dialog> 自体へのクリックは、背面(::backdrop)を押したときも届く。 */
const outside = (rect: DOMRect, event: MouseEvent) =>
  event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;

/** 開いている状態にそろえる。 */
export function syncMenuDialog(dialog: MenuDialog, open: boolean): void {
  if (open) {
    if (!dialog.open) dialog.showModal();
  } else if (dialog.open) {
    dialog.close();
  }
}

/** 背面のクリックと Esc を dismiss に流す。Esc は既定の閉じ方を止め、状態の変更を通して閉じる。 */
export type MenuDismissReason = "outside" | "escape" | "closed";

export function bindMenuDialog(dialog: MenuDialog, dismiss: (reason: MenuDismissReason) => void, signal: AbortSignal): void {
  dialog.addEventListener("click", event => {
    // <dialog> 自体へのクリック(背面を含む)だけを見る。中の項目へのクリックは対象外。
    const target = event.target as { localName?: string; open?: boolean } | null;
    if (target?.localName === "dialog" && target.open && outside(dialog.getBoundingClientRect(), event as MouseEvent)) dismiss("outside");
  }, { signal });
  dialog.addEventListener("cancel", event => {
    event.preventDefault();
    dismiss("escape");
  }, { signal });
  // Esc の操作条件などで、cancel を経ずにブラウザが閉じることがある。状態を合わせるために知らせる(dismiss は何度呼んでもよい)。
  dialog.addEventListener("close", () => { if (!dialog.open) dismiss("closed"); }, { signal });
}
