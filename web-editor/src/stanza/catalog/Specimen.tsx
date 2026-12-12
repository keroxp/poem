import { defineRef, html, type StanzaDefinition } from "poetic";
import { bindDialog, alertDialog } from "@/dialog.ts";
import { confirmDialog } from "@/confirm-dialog.ts";
import type { EntryId } from "@/catalog/entries.ts";
import { samples } from "./samples.tsx";

export const Specimen = (): StanzaDefinition => {
  const host = defineRef("div");
  const sample = samples[document.body.dataset.entry as EntryId];
  return {
    view: html(
      <div ref={host} class="specimen">
        {sample()}
      </div>,
    ),
    connect: ({ use, unsafeElement, signal }) => {
      const root = unsafeElement(use(host));
      const surfaces = new Map(
        [...root.querySelectorAll<HTMLDialogElement>("dialog.app-dialog")].map((dialog) => [
          dialog.id,
          bindDialog(dialog),
        ]),
      );
      use(host).addEventListener(
        "click",
        (event) => {
          const button = event.target instanceof Element ? event.target.closest("button") : null;
          if (!button) return;
          if (button.hasAttribute("data-catalog-alert")) {
            void alertDialog({ title: "読み込みが完了しました", message: "これは通知ダイアログの見本です。" });
          } else if (button.hasAttribute("data-catalog-confirm")) {
            void confirmDialog({
              title: "変更を適用しますか？",
              message: "これは確認ダイアログの見本です。",
              confirmLabel: "適用",
            });
          } else if (button.hasAttribute("data-catalog-destructive")) {
            void confirmDialog({
              title: "グループを削除しますか？",
              message: "これは表示見本です。実際の文書は変更されません。",
              confirmLabel: "削除",
              destructive: true,
            });
          } else if (button.dataset.open) surfaces.get(button.dataset.open)?.show();
          else if (button.matches("#ruby-save,#link-save")) button.closest("dialog")?.close();
        },
        { signal },
      );
      use(host).addEventListener(
        "submit",
        (event) => {
          event.preventDefault();
          if (event.target instanceof Element) event.target.closest("dialog")?.close();
        },
        { signal },
      );
    },
  };
};
