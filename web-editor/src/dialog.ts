import { dialogsStore, type DialogItem } from "./store/dialogs.ts";

/** 共通ダイアログの開閉。表示は Dialogs スタンザが、確定の結果と後処理はここが受け持つ。 */
export interface MessageDialogOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  secondaryLabel?: string;
  destructive?: boolean;
}

export type DialogResult = "confirm" | "secondary" | "cancel";

export type AttributeOptions =
  | { kind: "link"; label: string; address: string; allowRelative?: boolean; save(label: string, url: { href: string } | null): void }
  | { kind: "ruby"; base: string; reading: string; save(reading: string): void };

interface Pending {
  resolve(result: DialogResult): void;
  restoreFocus?: (() => void) | undefined;
  previous: Element | null;
}

let nextId = 0;
const pending = new Map<number, Pending>();

const blank: Omit<DialogItem, "id" | "kind"> = {
  title: "", message: "", confirmLabel: "OK", cancelLabel: "", secondaryLabel: "", destructive: false, label: "", value: "", editing: false,
};

function open(item: Omit<DialogItem, "id">, restoreFocus?: () => void) {
  const id = ++nextId;
  return new Promise<DialogResult>(resolve => {
    pending.set(id, { resolve, restoreFocus, previous: document.activeElement });
    dialogsStore.actions.add({ ...item, id });
  });
}

/** ダイアログが閉じた。結果を呼び出し側へ返し、フォーカスを戻す。 */
export function settleDialog(id: number, outcome: boolean | DialogResult) {
  const entry = pending.get(id);
  if (!entry) return;
  pending.delete(id);
  dialogsStore.actions.remove(id);
  if (entry.restoreFocus) entry.restoreFocus();
  else if (entry.previous instanceof HTMLElement && entry.previous.isConnected) entry.previous.focus();
  entry.resolve(outcome === true ? "confirm" : outcome === false ? "cancel" : outcome);
}

const attributes = new Map<number, AttributeOptions>();

export function allowsRelativeLink(id: number) {
  const options = attributes.get(id);
  return options?.kind === "link" && options.allowRelative;
}

export function choiceDialog(options: MessageDialogOptions): Promise<DialogResult> {
  return open({
    ...blank, kind: "message", title: options.title, message: options.message ?? "",
    confirmLabel: options.confirmLabel ?? "OK", cancelLabel: options.cancelLabel ?? "キャンセル",
    secondaryLabel: options.secondaryLabel ?? "", destructive: options.destructive ?? false,
  });
}

export async function messageDialog(options: MessageDialogOptions): Promise<boolean> {
  return (await open({
    ...blank, kind: "message", title: options.title, message: options.message ?? "",
    confirmLabel: options.confirmLabel ?? "OK", cancelLabel: options.cancelLabel ?? "",
    secondaryLabel: options.secondaryLabel ?? "", destructive: options.destructive ?? false,
  })) === "confirm";
}

export async function alertDialog(options: Omit<MessageDialogOptions, "cancelLabel" | "destructive">): Promise<void> {
  await messageDialog(options);
}

export function attributeDialog(options: AttributeOptions, restoreFocus?: () => void) {
  if (dialogsStore.get().items.length || dialogsStore.get().settingsOpen) return;
  const item = options.kind === "link"
    ? { ...blank, kind: "link" as const, label: options.label, value: options.address, editing: !!options.address }
    : { ...blank, kind: "ruby" as const, label: options.base, value: options.reading, editing: !!options.reading };
  const id = nextId + 1;
  attributes.set(id, options);
  return open(item, restoreFocus).finally(() => attributes.delete(id));
}

/** リンク・ルビのフォームの確定。保存の処理を呼んでから閉じる(閉じるのは呼び出し側のスタンザ)。 */
export function saveAttribute(id: number, kind: "link" | "ruby", label: string, url: { href: string } | null) {
  const options = attributes.get(id);
  if (options?.kind !== kind) return;
  if (options.kind === "link") options.save(label, url);
  else options.save(label);
}
