// 通知・確認のダイアログの見た目(Poetic のスタンザ)。dialog.ts の messageDialog が document.body に mount する。
// 開閉・フォーカス・結果の受け渡しは置く側(bindDialog)が持ち、ここは受け取った文言を描くだけ。
// 文言はテキストとして描くので、HTML として解釈されない。
import { stanza, html, type Props } from "poetic";

interface MessageDialogProps {
  title: string;
  /** 本文。null なら本文の欄を置かない */
  message: string | null;
  confirmLabel: string;
  /** キャンセルの文言。null ならキャンセルのボタンを置かない(通知) */
  cancelLabel: string | null;
  destructive: boolean;
  /** aria-labelledby と aria-describedby で結ぶ ID。文書の中で重ならない値を置く側が決める */
  titleId: string;
  messageId: string;
  confirm: () => void;
}

export const MessageDialog = stanza(({ useDerive }, props: Props<MessageDialogProps>) => {
  const view = useDerive(props, p => ({
    hasMessage: p.message !== null,
    hasCancel: p.cancelLabel !== null,
    describedBy: p.message !== null ? p.messageId : null,
    // [data-destructive] は値によらず効くので、危険な操作でないときは属性ごと外す
    destructive: p.destructive ? "" : null,
  }));

  return {
    view: html(
      <dialog class="app-dialog" role="alertdialog" aria-labelledby={props.bind.titleId} aria-describedby={view.bind.describedBy}>
        <h2 class="dialog-title" id={props.bind.titleId}>{props.bind.title}</h2>
        <div class="dialog-content" present={view.bind.hasMessage}>
          <p id={props.bind.messageId}>{props.bind.message}</p>
        </div>
        <div class="dialog-actions">
          <button type="button" data-dialog-cancel="" present={view.bind.hasCancel}>{props.bind.cancelLabel}</button>
          <button type="button" class="dialog-primary" data-destructive={view.bind.destructive} onClick={props.confirm}>{props.bind.confirmLabel}</button>
        </div>
      </dialog>
    ),
  };
});
