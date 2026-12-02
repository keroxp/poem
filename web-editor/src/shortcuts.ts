// ウィンドウ全体のショートカット(サイドバーの開閉・分割・タブの選択)を受け付けるかの判断。
// document や要素は引数で受け取るので、テストでは querySelector / closest を持つ値で代用できる。

type Modifiers = Pick<KeyboardEvent, "code" | "altKey" | "shiftKey" | "metaKey" | "ctrlKey">;
interface Queryable { querySelector(selector: string): unknown }
interface Closest { closest?(selector: string): unknown }

/** モーダルのダイアログが開いているか。開いているあいだ、ウィンドウ全体のショートカットは止める。 */
export const modalOpen = (doc: Queryable = document) => !!doc.querySelector("dialog[open]");

/** ショートカットを止めるべきか。IME の変換中と、ダイアログを開いているあいだ。 */
export const shortcutsBlocked = (event: Pick<KeyboardEvent, "isComposing">, doc: Queryable = document) =>
  event.isComposing || modalOpen(doc);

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
export function inFieldOutsideEditor(target: Closest | null | undefined) {
  return !!target?.closest?.("input, textarea, [contenteditable]") && !target.closest!(".cm-editor");
}
