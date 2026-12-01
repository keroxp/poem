// 確認ダイアログ。OK なら true、キャンセル・Esc なら false で解決する。
// 開いている間は dialog[open] があるので、他のキー操作は止まる。
export interface ConfirmOptions {
  title: string;
  message?: string;
  /** 確定ボタンの文言。 */
  confirmLabel?: string;
  cancelLabel?: string;
  /** 取り返しがつきにくい操作のとき、確定ボタンを強調する。 */
  destructive?: boolean;
}

export function confirmDialog({ title, message, confirmLabel = "OK", cancelLabel = "キャンセル", destructive }: ConfirmOptions): Promise<boolean> {
  return new Promise(resolve => {
    const dialog = document.createElement("dialog");
    dialog.className = "confirm-dialog";
    const heading = document.createElement("h2");
    heading.textContent = title;
    const id = `confirm-title-${Math.random().toString(36).slice(2)}`;
    heading.id = id;
    dialog.setAttribute("aria-labelledby", id);
    const actions = document.createElement("div");
    actions.className = "dialog-actions";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = cancelLabel;
    const confirm = document.createElement("button");
    confirm.type = "button";
    confirm.textContent = confirmLabel;
    if (destructive) confirm.dataset.destructive = "";
    actions.append(cancel, confirm);
    dialog.append(heading);
    if (message) {
      const body = document.createElement("p");
      body.textContent = message;
      dialog.append(body);
    }
    dialog.append(actions);

    const previous = document.activeElement as HTMLElement | null;
    let result = false;
    confirm.addEventListener("click", () => { result = true; dialog.close(); });
    cancel.addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => {
      dialog.remove();
      previous?.focus();
      resolve(result);
    }, { once: true });
    document.body.append(dialog);
    dialog.showModal();
    cancel.focus();
  });
}
