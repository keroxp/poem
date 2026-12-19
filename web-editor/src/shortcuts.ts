// ウィンドウ全体のショートカット(サイドバーの開閉・分割・タブの選択など)を受け付けるかの判断。

/** ショートカットを止めるべきか。IME の変換中と、ダイアログを開いているあいだ。 */
export const shortcutsBlocked = (event: Pick<KeyboardEvent, "isComposing">, modal: () => boolean) =>
  event.isComposing || modal();

/**
 * エディタ外の入力欄(一覧の名前の変更など)か。こうした欄ではキーを奪わない(フォーカスが外れると入力が確定してしまう)。
 */
export function inFieldOutsideEditor(target: { tagName?: string; isContentEditable?: boolean; classList?: { contains(name: string): boolean } } | null | undefined) {
  // 本文と、本文の中の検索・置換バーの入力欄は、エディタの一部として扱う。
  if (!target || target.classList?.contains("cm-content") || target.classList?.contains("find-input")) return false;
  return target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable === true;
}
