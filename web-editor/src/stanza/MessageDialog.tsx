import { html, type Props, type StanzaDefinition } from "poetic";
import type { MessageDialogOptions } from "@/dialog.ts";
import { root } from "@/poetic-root.ts";

const MessageDialog = (props: Props<{
  messageId: string | null;
  message: string;
  cancelLabel: string | null;
  confirmLabel: string;
  destructive: string | null;
  confirm: () => void;
}>): StanzaDefinition => ({
  view: html(
    <div>
      {props.bind.messageId.present(id => (
        <div class="dialog-content"><p id={id}>{props.bind.message}</p></div>
      ))}
      <div class="dialog-actions">
        {props.bind.cancelLabel.present(label => <button type="button" data-dialog-cancel="">{label}</button>)}
        <button type="button" class="dialog-primary" data-destructive={props.bind.destructive} onClick={props.confirm}>
          {props.bind.confirmLabel}
        </button>
      </div>
    </div>,
  ),
});

export function mountMessageDialog(
  element: HTMLDialogElement,
  { message, confirmLabel = "OK", cancelLabel, destructive }: MessageDialogOptions,
  messageId: string | null,
  confirm: () => void,
) {
  return root.mount(MessageDialog, element, {
    props: {
      messageId,
      message: message ?? "",
      cancelLabel: cancelLabel ?? null,
      confirmLabel,
      destructive: destructive ? "" : null,
      confirm,
    },
  });
}
