/** 共通ダイアログの開閉・キャンセル・フォーカス復帰。内容と確定処理は呼び出し側が持つ。 */
export interface DialogOptions {
  initialFocus?: () => HTMLElement | null | undefined;
  restoreFocus?: () => void;
}

export function bindDialog(element: HTMLDialogElement, options: DialogOptions = {}) {
  let previous: HTMLElement | null = null;
  element.addEventListener("click", event => {
    if ((event.target as Element).closest("[data-dialog-cancel]")) element.close();
  });
  element.addEventListener("close", () => {
    if (options.restoreFocus) options.restoreFocus();
    else if (previous?.isConnected) previous.focus();
    previous = null;
  });
  return {
    element,
    show() {
      if (element.open) return;
      previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      element.returnValue = "";
      element.showModal();
      const initial = options.initialFocus?.() ?? element.querySelector<HTMLElement>("[data-dialog-cancel], input, select, textarea, button");
      initial?.focus();
    },
    close(value = "") { element.close(value); },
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

/** 初回の遅延読み込み中も、背後の操作を防ぎ Esc で閉じられるようにする。 */
export function showLazyDialog(
  element: HTMLDialogElement,
  load: () => Promise<() => import("poetic").Mounted>,
  options: DialogOptions = {},
): Promise<boolean> {
  const controller = bindDialog(element, options);
  return new Promise((resolve, reject) => {
    let mounted: import("poetic").Mounted | undefined;
    // bindDialogのフォーカス復帰が先に実行され、呼び出し側の継続処理と競合しない。
    element.addEventListener("close", () => {
      mounted?.stop();
      element.remove();
      resolve(element.returnValue === "confirm");
    }, { once: true });
    document.body.append(element);
    controller.show();
    load().then(mount => {
      if (element.open) mounted = mount();
    }).catch(error => {
      if (!element.open) return;
      controller.close();
      reject(error);
    });
  });
}

export function messageDialog(options: MessageDialogOptions): Promise<boolean> {
  const id = `message-dialog-${++nextId}`;
  const element = document.createElement("dialog");
  element.className = "app-dialog";
  element.setAttribute("role", "alertdialog");
  const heading = document.createElement("h2");
  heading.className = "dialog-title";
  heading.id = `${id}-title`;
  heading.textContent = options.title;
  element.setAttribute("aria-labelledby", heading.id);
  element.append(heading);
  return showLazyDialog(element, async () => {
    const { mountMessageDialog } = await import("./stanza/MessageDialog.tsx");
    return () => {
      const messageId = options.message ? `${id}-message` : null;
      const mounted = mountMessageDialog(element, options, messageId, () => element.close("confirm"));
      if (messageId) element.setAttribute("aria-describedby", messageId);
      element.querySelector("button")?.focus();
      return mounted;
    };
  });
}

export async function alertDialog(options: Omit<MessageDialogOptions, "cancelLabel" | "destructive">): Promise<void> {
  await messageDialog(options);
}
