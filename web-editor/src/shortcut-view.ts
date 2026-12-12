// 設定の「キーボードショートカット」タブの表示状態を作る。Poetic にも DOM にも依存しない。
import { commands, formatKey, groupNames, keyParts } from "./keybindings.ts";

/** 記号キーを描くアイコン。記号はフォントで字形や位置が変わるので、アイコンで描く。 */
export const keySymbols = {
  "⌘": { icon: "keyCommand", name: "Command" }, "⌥": { icon: "keyOption", name: "Option" },
  "⇧": { icon: "keyShift", name: "Shift" }, "⌃": { icon: "keyCtrl", name: "Control" },
  "↑": { icon: "keyArrowUp", name: "上" }, "↓": { icon: "keyArrowDown", name: "下" },
  "←": { icon: "keyArrowLeft", name: "左" }, "→": { icon: "keyArrowRight", name: "右" },
  "⇥": { icon: "keyTab", name: "Tab" }, "⏎": { icon: "keyEnter", name: "Enter" },
  "⌫": { icon: "keyBackspace", name: "Backspace" }, "⌦": { icon: "keyDelete", name: "Delete" },
} as const;

export type KeySymbolIcon = (typeof keySymbols)[keyof typeof keySymbols]["icon"];

/** キー欄に並べる1つの要素。cap はキーの絵、or は「または」、text は文言。 */
export interface Chip { key: string; kind: "cap" | "or" | "text"; text: string; href: string | null; name: string | null }

export interface ShortcutRowState {
  id: string;
  label: string;
  customized: boolean;
  recording: boolean;
  empty: boolean;
  error: boolean;
  chips: Chip[];
  keysLabel: string;
  keysTitle: string;
  /** 右のボタンが「初期値に戻す」か（そうでなければ「変更」）。 */
  resets: boolean;
  actionLabel: string;
}

export interface ShortcutGroupState { name: string; rows: ShortcutRowState[] }

export interface ShortcutsViewState { groups: ShortcutGroupState[]; resetDisabled: boolean }

interface BindingsLike {
  keys(id: string): string[];
  customized(id: string): boolean;
  anyCustomized(): boolean;
}

export interface ShortcutsViewInput {
  /** 録画中のコマンド。 */
  recording: string | null;
  /** 録画中に押されている修飾キー（Ctrl, Alt, Shift, Meta）。 */
  held: readonly string[];
  /** 操作中の欄に出す失敗の理由。コマンド ID ごと。 */
  errors: Readonly<Record<string, string>>;
}

export const idleInput: ShortcutsViewInput = { recording: null, held: [], errors: {} };

const textChip = (key: string, text: string): Chip => ({ key, kind: "text", text, href: null, name: null });

function capChip(key: string, part: string): Chip {
  const symbol = (keySymbols as Record<string, { icon: KeySymbolIcon; name: string }>)[part];
  return symbol
    ? { key, kind: "cap", text: "", href: "#shortcut-" + symbol.icon, name: symbol.name }
    : { key, kind: "cap", text: part, href: null, name: null };
}

/** 録画中に押されている修飾キー。何も押されていなければ促す文言だけ。 */
function heldChips(held: readonly string[]): Chip[] {
  if (!held.length) return [textChip("prompt", "キーを押す…")];
  return [...keyParts(`${held.join("-")}-a`).slice(0, -1).map((part, index) => capChip(`held:${index}`, part)), textChip("more", "…")];
}

function chipsFor(keys: string[]): Chip[] {
  return keys.flatMap((key, index) => [
    ...(index ? [{ key: `or:${index}`, kind: "or", text: "または", href: null, name: null } as Chip] : []),
    ...keyParts(key).map((part, position) => capChip(`${index}:${position}`, part)),
  ]);
}

export function shortcutsViewState(bindings: BindingsLike, input: ShortcutsViewInput = idleInput): ShortcutsViewState {
  return {
    resetDisabled: !bindings.anyCustomized(),
    groups: groupNames.map(name => ({
      name,
      rows: commands.filter(command => command.group === name).map(command => {
        const keys = bindings.keys(command.id);
        const recording = input.recording === command.id;
        const customized = bindings.customized(command.id);
        const error = input.errors[command.id];
        const current = keys.length ? keys.map(key => formatKey(key)).join("、") : "未設定";
        const change = `${command.label}のショートカットを変更`;
        return {
          id: command.id,
          label: command.label,
          customized,
          recording,
          empty: !keys.length && !recording,
          error: error !== undefined,
          chips: error !== undefined ? [textChip("error", error)]
            : recording ? heldChips(input.held)
            : keys.length ? chipsFor(keys) : [textChip("empty", "未設定")],
          keysLabel: error ?? `${command.label}: ${current}`,
          keysTitle: change,
          // 変更済みで録画中でなければ初期値に戻す操作、そうでなければ編集の操作になる。
          resets: customized && !recording,
          actionLabel: customized && !recording ? `${command.label}のショートカットを初期値に戻す` : change,
        };
      }),
    })),
  };
}
