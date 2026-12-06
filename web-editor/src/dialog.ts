import { mount } from "poetic";
import { MessageDialog } from "./message-dialog.stanza.tsx";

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

/**
 * 通知・確認用の内容を共通の枠に載せる。枠の DOM はスタンザ(MessageDialog)が描き、閉じたら外す。
 * ユーザー文字列はHTMLとして解釈しない。
 */
export function messageDialog({ title, message, confirmLabel = "OK", cancelLabel, destructive }: MessageDialogOptions): Promise<boolean> {
  return new Promise(resolve => {
    const id = ++nextId;
    let controller: ReturnType<typeof bindDialog> | undefined;
    const mounted = mount(MessageDialog, document.body, {
      props: {
        title,
        message: message || null,
        confirmLabel,
        cancelLabel: cancelLabel ?? null,
        destructive: Boolean(destructive),
        titleId: `message-dialog-${id}-title`,
        messageId: `message-dialog-${id}-message`,
        confirm: () => controller?.close("confirm"),
      },
    });
    const element = mounted.element as HTMLDialogElement;
    // 最初のフォーカスは、キャンセルがあればキャンセル、なければ確定(bindDialog の既定)。
    controller = bindDialog(element);
    // bindDialogのフォーカス復帰が先に実行され、呼び出し側の継続処理と競合しない。
    element.addEventListener("close", () => {
      const accepted = element.returnValue === "confirm";
      mounted.stop();
      resolve(accepted);
    }, { once: true });
    controller.show();
  });
}

export async function alertDialog(options: Omit<MessageDialogOptions, "cancelLabel" | "destructive">): Promise<void> {
  await messageDialog(options);
}
