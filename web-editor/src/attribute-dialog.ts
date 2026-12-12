import { showLazyDialog } from "./dialog.ts";

export type AttributeOptions =
  | { kind: "link"; label: string; address: string; save(label: string, url: URL | null): void }
  | { kind: "ruby"; base: string; reading: string; save(reading: string): void };

export function attributeDialog(options: AttributeOptions, restoreFocus?: () => void) {
  if (document.querySelector("dialog[open]")) return;
  const element = document.createElement("dialog");
  element.id = `${options.kind}-dialog`;
  element.className = "app-dialog";
  element.setAttribute("aria-labelledby", `${options.kind}-title`);
  if (options.kind === "ruby") element.setAttribute("aria-describedby", "ruby-base");
  return showLazyDialog(element, async () => {
    const { mountAttributeForm } = await import("./stanza/AttributeForm.tsx");
    return () => mountAttributeForm(element, options, () => element.close("confirm"));
  }, { restoreFocus });
}
