// ウィンドウ全体のショートカット(サイドバーの開閉・分割・タブの選択)を受け付けるかの判断。

type Modifiers = Pick<KeyboardEvent, "code" | "altKey" | "shiftKey" | "metaKey" | "ctrlKey">;

/** ショートカットを止めるべきか。IME の変換中と、ダイアログを開いているあいだ。 */
export const shortcutsBlocked = (event: Pick<KeyboardEvent, "isComposing">, modal: () => boolean) =>
  event.isComposing || modal();

/**
 * タブを選ぶキー(Mac は ⌘+数字、それ以外は Ctrl+数字)なら、その数字。違えば undefined。
 * 数字は配列によらず物理キー(code)で判定する。Alt・Shift との組み合わせは対象外。
 */
export function tabDigit(event: Modifiers, mac: boolean): number | undefined {
  const match = /^Digit(\d)$/.exec(event.code);
  if (!match || event.altKey || event.shiftKey) return undefined;
  if (!(mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey)) return undefined;
  return Number(match[1]);
}

/**
 * エディタ外の入力欄(一覧の名前の変更など)か。こうした欄ではキーを奪わない(フォーカスが外れると入力が確定してしまう)。
 */
export function inFieldOutsideEditor(target: { tagName?: string; isContentEditable?: boolean; classList?: { contains(name: string): boolean } } | null | undefined) {
  // 本文と、本文の中の検索・置換バーの入力欄は、エディタの一部として扱う。
  if (!target || target.classList?.contains("cm-content") || target.classList?.contains("find-input")) return false;
  return target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable === true;
}
