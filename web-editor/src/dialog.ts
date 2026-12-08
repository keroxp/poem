/** 共通ダイアログの開閉・キャンセル・エラー・フォーカス復帰。内容と確定処理は呼び出し側が持つ。 */
export interface DialogOptions {
  initialFocus?: () => HTMLElement | null | undefined;
  restoreFocus?: () => void;
}

export function bindDialog(element: HTMLDialogElement, options: DialogOptions = {}) {
  let previous: HTMLElement | null = null;
  const error = element.querySelector<HTMLElement>(".dialog-error");
  let invalidField: HTMLInputElement | null = null;
  let previousDescription: string | null = null;
  const clearError = () => {
    if (error) { error.hidden = true; error.textContent = ""; }
    if (invalidField) {
      invalidField.removeAttribute("aria-invalid");
      if (previousDescription === null) invalidField.removeAttribute("aria-describedby");
      else invalidField.setAttribute("aria-describedby", previousDescription);
    }
    invalidField = null;
    previousDescription = null;
  };
  element.addEventListener("click", event => {
    if ((event.target as Element).closest("[data-dialog-cancel]")) element.close();
  });
  element.addEventListener("close", () => {
    clearError();
    if (options.restoreFocus) options.restoreFocus();
    else if (previous?.isConnected) previous.focus();
    previous = null;
  });
  return {
    element,
    show() {
      if (element.open) return;
      previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      clearError();
      element.returnValue = "";
      element.showModal();
      const initial = options.initialFocus?.() ?? element.querySelector<HTMLElement>("[data-dialog-cancel], input, select, textarea, button");
      initial?.focus();
    },
    close(value = "") { element.close(value); },
    clearError,
    showError(message: string, field?: HTMLInputElement) {
      clearError();
      if (error) { error.textContent = message; error.hidden = false; }
      if (field) {
        invalidField = field;
        previousDescription = field.getAttribute("aria-describedby");
        field.setAttribute("aria-invalid", "true");
        if (error?.id) field.setAttribute("aria-describedby", [previousDescription, error.id].filter(Boolean).join(" "));
        field.focus();
      }
    },
  };
}

export interface MessageDialogOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

let nextId = 0;

/** 通知・確認用の内容を共通の枠に載せる。ユーザー文字列はHTMLとして解釈しない。 */
export function messageDialog({ title, message, confirmLabel = "OK", cancelLabel, destructive }: MessageDialogOptions): Promise<boolean> {
  return new Promise(resolve => {
    const element = document.createElement("dialog");
    element.className = "app-dialog";
    element.setAttribute("role", "alertdialog");
    const heading = document.createElement("h2");
    heading.className = "dialog-title";
    heading.id = `message-dialog-${++nextId}-title`;
    heading.textContent = title;
    element.setAttribute("aria-labelledby", heading.id);
    const content = document.createElement("div");
    content.className = "dialog-content";
    if (message) {
      const body = document.createElement("p");
      body.id = `message-dialog-${nextId}-message`;
      body.textContent = message;
      content.append(body);
      element.setAttribute("aria-describedby", body.id);
    }
    const actions = document.createElement("div");
    actions.className = "dialog-actions";
    let cancel: HTMLButtonElement | undefined;
    if (cancelLabel !== undefined) {
      cancel = document.createElement("button");
      cancel.type = "button";
      cancel.dataset.dialogCancel = "";
      cancel.textContent = cancelLabel;
      actions.append(cancel);
    }
    const confirm = document.createElement("button");
    confirm.type = "button";
    confirm.className = "dialog-primary";
    confirm.textContent = confirmLabel;
    if (destructive) confirm.dataset.destructive = "";
    actions.append(confirm);
    element.append(heading, content, actions);
    const controller = bindDialog(element, { initialFocus: () => cancel ?? confirm });
    confirm.addEventListener("click", () => controller.close("confirm"));
    // bindDialogのフォーカス復帰が先に実行され、呼び出し側の継続処理と競合しない。
    element.addEventListener("close", () => {
      const accepted = element.returnValue === "confirm";
      element.remove();
      resolve(accepted);
    }, { once: true });
    document.body.append(element);
    controller.show();
  });
}

export async function alertDialog(options: Omit<MessageDialogOptions, "cancelLabel" | "destructive">): Promise<void> {
  await messageDialog(options);
}
