import { defineRef, html, type StanzaDefinition } from "poetic";
import { attributeDialog } from "@/attribute-dialog.ts";
import { alertDialog } from "@/dialog.ts";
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
    connect: ({ use, signal }) => {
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
          } else if (button.dataset.open === "link-dialog") {
            void attributeDialog({ kind: "link", label: "例", address: "", save() {} });
          } else if (button.dataset.open === "ruby-dialog") {
            void attributeDialog({ kind: "ruby", base: "言葉", reading: "ことば", save() {} });
          }
        },
        { signal },
      );
    },
  };
};
