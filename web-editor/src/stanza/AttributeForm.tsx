import { defineDerived, defineRef, defineState, html, type Props, type StanzaDefinition } from "poetic";
import type { AttributeOptions } from "@/attribute-dialog.ts";
import { linkAddress } from "@/inline.ts";
import { root } from "@/poetic-root.ts";

type FormProps = { editing: boolean; remove(): void };

function actions(kind: "link" | "ruby", props: Props<FormProps>) {
  const submit = defineDerived(props, p => ({ label: p.editing ? "保存" : "追加" }));
  return (
    <div class="dialog-actions">
      <button class="dialog-secondary" type="button" id={`${kind}-remove`} hidden={props.bind.editing.not()} onClick={props.remove}>
        {kind === "link" ? "リンクを解除" : "ルビを解除"}
      </button>
      <button type="button" data-dialog-cancel="" id={`${kind}-cancel`}>キャンセル</button>
      <button class="dialog-primary" type="submit" id={`${kind}-save`}>{submit.bind.label}</button>
    </div>
  );
}

const LinkForm = (props: Props<FormProps & {
  label: string;
  address: string;
  save(label: string, url: URL): void;
}>): StanzaDefinition => {
  const form = defineRef("form");
  const title = defineDerived(props, p => ({ text: p.editing ? "リンクを編集" : "リンクを追加" }));
  const label = defineRef("input");
  const address = defineRef("input");
  const [state, events] = defineState({ invalid: false }, { fail: () => ({ invalid: true }) });
  const error = defineDerived(state, s => ({
    invalid: s.invalid ? "true" : null,
    description: s.invalid ? "link-error" : null,
  }));
  return {
    view: html(
      <form ref={form} class="dialog-form" id="link-form">
        <h2 class="dialog-title" id="link-title">{title.bind.text}</h2>
        <div class="dialog-content">
          <label>表示する文字 <input ref={label} id="link-label" type="text" /></label>
          <label>
            リンク先
            <input ref={address} id="link-address" type="text" inputmode="url" placeholder="https://example.com"
              aria-invalid={error.bind.invalid} aria-describedby={error.bind.description} />
          </label>
        </div>
        <p class="dialog-error" id="link-error" role="alert" hidden={state.bind.invalid.not()}>
          有効なリンク先を入力してください。
        </p>
        {actions("link", props)}
      </form>,
    ),
    connect: ({ use, signal }) => {
      use(label).value = use(props).label;
      use(address).value = use(props).address;
      use(address).focus();
      use(form).addEventListener("submit", event => {
        event.preventDefault();
        const url = linkAddress(use(address).value);
        if (!url) {
          use(events).fail();
          use(address).focus();
          return;
        }
        use(props).save(use(label).value || url.href, url);
      }, { signal });
    },
  };
};

const RubyForm = (props: Props<FormProps & {
  base: string;
  reading: string;
  save(reading: string): void;
}>): StanzaDefinition => {
  const form = defineRef("form");
  const copy = defineDerived(props, p => ({ title: p.editing ? "ルビを編集" : "ルビを追加", base: `対象: ${p.base}` }));
  const reading = defineRef("input");
  return {
    view: html(
      <form ref={form} class="dialog-form" id="ruby-form">
        <h2 class="dialog-title" id="ruby-title">{copy.bind.title}</h2>
        <div class="dialog-content">
          <p class="dialog-description" id="ruby-base">{copy.bind.base}</p>
          <label>ルビ <input ref={reading} id="ruby-reading" type="text" placeholder="よみがな" /></label>
        </div>
        {actions("ruby", props)}
      </form>,
    ),
    connect: ({ use, signal }) => {
      use(reading).value = use(props).reading;
      use(reading).focus();
      use(form).addEventListener("submit", event => {
        event.preventDefault();
        use(props).save(use(reading).value.trim());
      }, { signal });
    },
  };
};

export function mountAttributeForm(element: HTMLDialogElement, options: AttributeOptions, close: () => void) {
  if (options.kind === "ruby") {
    const save = (reading: string) => { options.save(reading); close(); };
    return root.mount(RubyForm, element, {
      props: { base: options.base, reading: options.reading, editing: !!options.reading, save, remove: () => save("") },
    });
  }
  const save = (label: string, url: URL | null) => { options.save(label, url); close(); };
  return root.mount(LinkForm, element, {
    props: { label: options.label, address: options.address, editing: !!options.address, save, remove: () => save(options.label, null) },
  });
}
