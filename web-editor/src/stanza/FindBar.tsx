import { defineDerived, defineHandler, defineRef, html, type Props, type StanzaDefinition } from "poetic";
import { icon } from "./icon.ts";
import type { IconName } from "@/icons.ts";
import type { FindOption, FindState } from "@/store/find.ts";

interface FindValues { search: string; replace: string }

export interface FindFields {
  read(): FindValues;
  sync(values: FindValues): void;
  focusSearch(select?: boolean): void;
  focusReplace(): void;
}

/** 欄とキー操作はバーが持ち、検索条件の同期と本文操作は CodeMirror のパネルへ渡す。 */
export const FindBar = (props: Props<{
  state: FindState;
  connectFields(fields: FindFields): void;
  input(): void;
  openReplace(): void;
  toggleOption(args: { option: FindOption }): void;
  toggleReplace(): void;
  run(args: { name: string }): void;
}>): StanzaDefinition => {
  const search = defineRef("input");
  const replace = defineRef("input");
  const keydown = defineHandler<KeyboardEvent>(({ use }, event) => {
    const mod = event.metaKey || event.ctrlKey;
    const { run, openReplace } = use(props);
    if (event.key === "Escape") {
      event.preventDefault();
      run({ name: "close" });
    } else if (event.key === "Enter" && mod && event.altKey) {
      event.preventDefault();
      run({ name: "replace-all" });
    } else if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      if (use(replace).contains(event.target)) run({ name: "replace" });
      else run({ name: event.shiftKey ? "previous" : "next" });
    } else if (mod && event.key.toLowerCase() === "g") {
      event.preventDefault();
      run({ name: event.shiftKey ? "previous" : "next" });
    } else if (mod && event.key.toLowerCase() === "f") {
      event.preventDefault();
      if (event.altKey) openReplace();
      else {
        use(search).focus();
        use(search).select();
      }
    }
  });
  const copy = defineDerived(props, p => ({
    expanded: String(p.state.replaceOpen),
    toggleLabel: p.state.replaceOpen ? "置換を隠す" : "置換を表示",
    invalid: p.state.invalid ? "true" : null,
    replaceHidden: !p.state.replaceOpen,
  }));
  const option = (name: FindOption, title: string, glyph: IconName) => (
    <button type="button" class="find-option bar-button" data-option={name} title={title} aria-label={title}
      aria-pressed={props.bind.state.bind[name]} onClick={props.toggleOption.with({ option: name })}>
      {icon(glyph)}
    </button>
  );
  const action = (name: string, title: string, label: string | null, glyph: IconName | null) => (
    <button type="button" class="find-action bar-button" data-action={name} title={title} aria-label={title}
      onClick={props.run.with({ name })}>
      {label ?? icon(glyph!)}
    </button>
  );
  return {
    view: html(
      <div class="find-bar" role="search" onKeyDown={keydown}>
        <div class="find-row">
          <button type="button" class="find-toggle bar-button" title="置換を表示（⌥⌘F）" aria-label={copy.bind.toggleLabel}
            aria-expanded={copy.bind.expanded} onClick={props.toggleReplace}>
            {icon("chevronRight", { present: props.bind.state.bind.replaceOpen.not() })}
            {icon("chevronDown", { present: props.bind.state.bind.replaceOpen })}
          </button>
          <input ref={search} onInput={props.input} class="find-input" type="text" placeholder="検索" aria-label="検索" main-field="true" spellcheck="false"
            aria-invalid={copy.bind.invalid} />
          {option("caseSensitive", "大文字と小文字を区別", "caseSensitive")}
          {option("wholeWord", "単語単位で検索", "wholeWord")}
          {option("regexp", "正規表現", "regexp")}
          <span class="find-count" role="status" aria-live="polite">{props.bind.state.bind.count}</span>
          {action("previous", "前の一致（⇧⌘G）", null, "arrowUp")}
          {action("next", "次の一致（⌘G）", null, "arrowDown")}
          {action("close", "閉じる（Esc）", null, "close")}
        </div>
        <div class="find-row find-replace-row" hidden={copy.bind.replaceHidden}>
          <input ref={replace} onInput={props.input} class="find-input" type="text" placeholder="置換後" aria-label="置換後の文字列" spellcheck="false" />
          {action("replace", "置換して次へ（Enter）", "置換", null)}
          {action("replace-all", "すべて置換（⌥⌘Enter）", "すべて置換", null)}
        </div>
      </div>,
    ),
    connect: ({ use }) => {
      const input = use(search), replacement = use(replace);
      use(props).connectFields({
        read: () => ({ search: input.value, replace: replacement.value }),
        sync(values) {
          if (input.value !== values.search) input.value = values.search;
          if (replacement.value !== values.replace) replacement.value = values.replace;
        },
        focusSearch(select) {
          input.focus();
          if (select) input.select();
        },
        focusReplace: () => replacement.focus(),
      });
    },
  };
};
