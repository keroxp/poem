import { messageDialog } from "./dialog.ts";
import type { MessageDialogOptions } from "./dialog.ts";

export type ConfirmOptions = MessageDialogOptions;

export function confirmDialog({ cancelLabel = "キャンセル", ...options }: ConfirmOptions): Promise<boolean> {
  return messageDialog({ ...options, cancelLabel });
}
