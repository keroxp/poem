import { defineDerived, defineEach, defineHandler, defineRef, defineState, defineStore, html, type Props, type StanzaDefinition } from "poetic";
import { allowsRelativeLink, saveAttribute, settleDialog } from "@/dialog.ts";
import { linkAddress, relativeMarkdownLink } from "@/inline.ts";
import { dialogsStore } from "@/store/dialogs.ts";

type Item = { id: number; title: string; message: string; confirmLabel: string; cancelLabel: string; secondaryLabel: string; destructive: boolean; label: string; value: string; editing: boolean };

const MessageBody = (props: Props<{ id: number; title: string; message: string; confirmLabel: string; cancelLabel: string; secondaryLabel: string; destructive: boolean }>): StanzaDefinition => {
  const view = defineDerived(props, p => ({
    destructive: p.destructive ? "" : null, hasMessage: p.message !== "", hasCancel: p.cancelLabel !== "",
    hasSecondary: p.secondaryLabel !== "",
    messageId: `message-dialog-${p.id}-message`, titleId: `message-dialog-${p.id}-title`,
  }));
  const confirm = defineHandler(({ use }) => settleDialog(use(props).id, "confirm"));
  const secondary = defineHandler(({ use }) => settleDialog(use(props).id, "secondary"));
  const cancel = defineHandler(({ use }) => settleDialog(use(props).id, "cancel"));
  return {
    view: html(
      <div class="dialog-message">
        <h2 class="dialog-title" id={view.bind.titleId}>{props.bind.title}</h2>
        <div class="dialog-content" hidden={view.bind.hasMessage.not()}>
          <p id={view.bind.messageId}>{props.bind.message}</p>
        </div>
        <div class="dialog-actions">
          <button type="button" class="dialog-secondary" hidden={view.bind.hasSecondary.not()} onClick={secondary}>{props.bind.secondaryLabel}</button>
          <button type="button" hidden={view.bind.hasCancel.not()} onClick={cancel}>{props.bind.cancelLabel}</button>
          <button type="button" class="dialog-primary" data-destructive={view.bind.destructive} onClick={confirm}>{props.bind.confirmLabel}</button>
        </div>
      </div>,
    ),
  };
};

// リンク・ルビのフォーム共通の操作欄。呼び出したスタンザの定義の中で書く。
function defineFormActions(kind: "link" | "ruby", props: Props<{ id: number; editing: boolean }>, remove: ReturnType<typeof defineHandler>) {
  const view = defineDerived(props, p => ({ submit: p.editing ? "保存" : "追加" }));
  const cancel = defineHandler(({ use }) => settleDialog(use(props).id, false));
  return (
    <div class="dialog-actions">
      <button class="dialog-secondary" type="button" hidden={props.bind.editing.not()} onClick={remove}>
        {kind === "link" ? "リンクを解除" : "ルビを解除"}
      </button>
      <button type="button" onClick={cancel}>キャンセル</button>
      <button class="dialog-primary" type="submit">{view.bind.submit}</button>
    </div>
  );
}

const LinkForm = (props: Props<{ id: number; label: string; value: string; editing: boolean }>): StanzaDefinition => {
  const title = defineDerived(props, p => ({ text: p.editing ? "リンクを編集" : "リンクを追加" }));
  const label = defineRef("input");
  const address = defineRef("input");
  const [state, events] = defineState({ invalid: false }, { fail: () => ({ invalid: true }) });
  const error = defineDerived(state, s => ({ invalid: s.invalid ? "true" : null, description: s.invalid ? "link-error" : null }));
  const finish = (id: number, text: string, url: { href: string } | null) => { saveAttribute(id, "link", text, url); settleDialog(id, true); };
  const submit = defineHandler(({ use }, event) => {
    event.preventDefault();
    const value = use(address).value;
    const url = linkAddress(value) ?? (allowsRelativeLink(use(props).id) ? relativeMarkdownLink(value) : null);
    if (!url) {
      use(events).fail();
      use(address).focus();
      return;
    }
    finish(use(props).id, use(label).value || url.href, url);
  });
  const remove = defineHandler(({ use }) => finish(use(props).id, use(props).label, null));
  return {
    view: html(
      <form onSubmit={submit} class="dialog-form" id="link-form">
        <h2 class="dialog-title" id="link-title">{title.bind.text}</h2>
        <div class="dialog-content">
          <label>表示する文字 <input ref={label} id="link-label" type="text" /></label>
          <label>
            リンク先
            <input ref={address} id="link-address" type="text" inputmode="url" placeholder="https://example.com" autofocus
              aria-invalid={error.bind.invalid} aria-describedby={error.bind.description} />
          </label>
        </div>
        <p class="dialog-error" id="link-error" role="alert" hidden={state.bind.invalid.not()}>有効なリンク先を入力してください。</p>
        {defineFormActions("link", props, remove)}
      </form>,
    ),
    connect: ({ use }) => {
      use(label).value = use(props).label;
      use(address).value = use(props).value;
    },
  };
};

const RubyForm = (props: Props<{ id: number; label: string; value: string; editing: boolean }>): StanzaDefinition => {
  const copy = defineDerived(props, p => ({ title: p.editing ? "ルビを編集" : "ルビを追加", base: `対象: ${p.label}` }));
  const reading = defineRef("input");
  const finish = (id: number, text: string) => { saveAttribute(id, "ruby", text, null); settleDialog(id, true); };
  const submit = defineHandler(({ use }, event) => {
    event.preventDefault();
    finish(use(props).id, use(reading).value.trim());
  });
  const remove = defineHandler(({ use }) => finish(use(props).id, ""));
  return {
    view: html(
      <form onSubmit={submit} class="dialog-form" id="ruby-form">
        <h2 class="dialog-title" id="ruby-title">{copy.bind.title}</h2>
        <div class="dialog-content">
          <p class="dialog-description" id="ruby-base">{copy.bind.base}</p>
          <label>ルビ <input ref={reading} id="ruby-reading" type="text" placeholder="よみがな" autofocus /></label>
        </div>
        {defineFormActions("ruby", props, remove)}
      </form>,
    ),
    connect: ({ use }) => {
      use(reading).value = use(props).value;
    },
  };
};

/** 1つのダイアログ。開くと同時にモーダルにし、閉じたら(Esc・キャンセル・確定)結果を dialog.ts へ返す。 */
const AppDialog = (props: Props<Item & { kind: string }>): StanzaDefinition => {
  const dialog = defineRef("dialog");
  const view = defineDerived(props, p => ({
    role: p.kind === "message" ? "alertdialog" : null,
    labelledby: p.kind === "message" ? `message-dialog-${p.id}-title` : `${p.kind}-title`,
    describedby: p.kind === "message" && p.message ? `message-dialog-${p.id}-message` : p.kind === "ruby" ? "ruby-base" : null,
    message: p.kind === "message", link: p.kind === "link", ruby: p.kind === "ruby",
  }));
  // 確定(settleDialog(id, true))は一覧から外して終える。ここへ届くのは取消し・Esc で閉じたとき。
  const closed = defineHandler(({ use }) => settleDialog(use(props).id, false));
  return {
    view: html(
      <dialog class="app-dialog" ref={dialog} role={view.bind.role} aria-labelledby={view.bind.labelledby}
        aria-describedby={view.bind.describedby} onClose={closed}>
        <MessageBody present={view.bind.message} id={props.bind.id} title={props.bind.title} message={props.bind.message}
          confirmLabel={props.bind.confirmLabel} cancelLabel={props.bind.cancelLabel} secondaryLabel={props.bind.secondaryLabel} destructive={props.bind.destructive} />
        <LinkForm present={view.bind.link} id={props.bind.id} label={props.bind.label} value={props.bind.value} editing={props.bind.editing} />
        <RubyForm present={view.bind.ruby} id={props.bind.id} label={props.bind.label} value={props.bind.value} editing={props.bind.editing} />
      </dialog>,
    ),
    connect: ({ use }) => use(dialog).showModal(),
  };
};

/** 開いている小型ダイアログの置き場。アプリの文書ごとに1つ置く。 */
export const Dialogs = (): StanzaDefinition => {
  const dialogs = defineStore(dialogsStore);
  const rows = defineEach(dialogs, state => state.items, item => String(item.id));
  return {
    view: html(
      <div class="dialogs">
        {rows.map(row => (
          <AppDialog id={row.bind.id} kind={row.bind.kind} title={row.bind.title} message={row.bind.message}
            confirmLabel={row.bind.confirmLabel} cancelLabel={row.bind.cancelLabel} secondaryLabel={row.bind.secondaryLabel} destructive={row.bind.destructive}
            label={row.bind.label} value={row.bind.value} editing={row.bind.editing} />
        ))}
      </div>,
    ),
  };
};
