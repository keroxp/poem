import { createCommand, defineCommand, defineDerived, defineHandler, defineRef, defineState, html, type ElementHandle, type Props, type StanzaDefinition } from "poetic";
import type { Toggle, ToolbarState } from "@/store/toolbar.ts";
import { icon } from "./icon.ts";

const inline = [
  { name: "bold", label: "太字", title: "太字（⌘B）", glyph: () => <strong>B</strong> },
  { name: "italic", label: "斜体", title: "斜体", glyph: () => <em>I</em> },
  { name: "underline", label: "下線", title: "下線（⌘U）", glyph: () => <u>U</u> },
  { name: "strike", label: "取り消し線", title: "取り消し線", glyph: () => <s>S</s> },
  { name: "inline-code", label: "インラインコード", title: "インラインコード（⌘E）", glyph: () => <code>{"</>"}</code> },
  { name: "emphasis", label: "強調（傍点）", title: "強調（傍点）（⇧⌘E）", glyph: () => <span class="emphasis-icon">文</span> },
  { name: "ruby", label: "ルビ", title: "ルビ（⇧⌘R）", glyph: () => <ruby class="ruby-icon">字<rt>じ</rt></ruby> },
  { name: "link", label: "リンクを追加・編集", title: "リンクを追加・編集", glyph: () => icon("link") },
] as const;
const blocks = [
  { name: "bullet-list", label: "箇条書き", title: "箇条書き", glyph: () => icon("bulletList") },
  { name: "numbered-list", label: "番号付きリスト", title: "番号付きリスト", glyph: () => icon("numberedList") },
  { name: "quote", label: "引用", title: "引用", glyph: () => icon("quote") },
  { name: "code", label: "コードブロック", title: "コードブロック", glyph: () => icon("codeBlock") },
] as const;
const outline = [
  { name: "indent", label: "字下げ" },
  { name: "outdent", label: "字上げ" },
  { name: "move-up", label: "上へ移動" },
  { name: "move-down", label: "下へ移動" },
  { name: "duplicate", label: "子項目ごと複製" },
  { name: "kind", label: "行の種類を切り替え" },
  { name: "toggle-prose", label: "文章モードを切り替え" },
  { name: "line", label: "行選択を広げる" },
  { name: "grow", label: "単語選択を広げる" },
  { name: "all-matches", label: "すべての一致を選択" },
] as const;

type Tools = {
  state: ToolbarState;
  run(args: { name: Toggle }): void;
};

function preserveSelection() {
  return defineHandler<MouseEvent>((_, event) => event.preventDefault());
}

function buttons(props: Props<Tools>, items: readonly (typeof inline[number] | typeof blocks[number])[]) {
  const mouseDown = preserveSelection();
  return items.map(({ name, label, title, glyph }) =>
    <button type="button" class="bar-button" data-action={name} title={title} aria-label={label}
      aria-pressed={props.bind.state.bind[name]} onMouseDown={mouseDown} onClick={props.run.with({ name })}>{glyph()}</button>);
}

export const FormatButtons = (props: Props<Tools>): StanzaDefinition => ({
  view: html(<div class="desktop-format" role="group" aria-label="文字装飾">{buttons(props, inline)}</div>),
});

export const PaneToolbar = (props: Props<Tools & { heading(button: ElementHandle): void }>): StanzaDefinition => {
  const heading = defineRef("button");
  const toggleHeading = defineHandler(({ use }) => use(props).heading(use(heading)));
  const label = defineDerived(props, p => ({ text: "段落の種類：" + p.state.heading }));
  return {
    view: html(
      <div class="pane-toolbar-main">
        <div class="heading-tools" role="group" aria-label="段落の種類">
          <button ref={heading} type="button" class="bar-button heading-menu" aria-haspopup="menu" aria-expanded={props.bind.state.bind.expanded}
            title="段落の種類" aria-label={label.bind.text} disabled={props.bind.state.bind.onTitle} onClick={toggleHeading}>
            <span class="heading-menu-label">{props.bind.state.bind.heading}</span>{icon("chevronDown")}
          </button>
        </div>
        <FormatButtons state={props.bind.state} run={props.run} />
        <div class="block-tools" role="group" aria-label="段落">{buttons(props, blocks)}</div>
      </div>,
    ),
  };
};

const copyBody = createCommand<{ kind: string }>("copy-body");

export const BrowserActions = (props: Props<{
  state: ToolbarState;
  run(args: { name: Toggle | typeof outline[number]["name"] }): void;
  copy(kind: string): Promise<string>;
}>): StanzaDefinition => {
  const root = defineRef("div");
  const mouseDown = preserveSelection();
  const copyRequest = defineCommand(copyBody);
  const escape = defineHandler<KeyboardEvent>((_, event) => {
    if (event.key !== "Escape") return;
    const menu = (event.target as Element).closest<HTMLDetailsElement>("details[open]");
    if (!menu) return;
    menu.open = false;
    menu.querySelector("summary")?.focus();
  });
  const [copy, actions] = defineState({ label: "本文をコピー" }, {
    show: (_, label: string) => ({ label }),
  });
  const button = ({ name, label }: typeof inline[number] | typeof blocks[number]) =>
    <button type="button" data-action={name} aria-pressed={props.bind.state.bind[name]} onMouseDown={mouseDown} onClick={props.run.with({ name })}>
      {label + (name === "ruby" || name === "link" ? "…" : "")}
    </button>;
  return {
    view: html(
      <div class="editor-actions" aria-label="編集操作" ref={root} onKeyDown={escape}>
        <details class="browser-format">
          <summary>文字装飾</summary>
          <div class="action-menu">{inline.map(button)}</div>
        </details>
        {blocks.filter(item => item.name === "quote" || item.name === "code").map(button)}
        <details class="browser-outline">
          <summary>アウトライン</summary>
          <div class="action-menu">{outline.map(({ name, label }) =>
            <button type="button" data-action={name} onMouseDown={mouseDown} onClick={props.run.with({ name })}>{label}</button>)}</div>
        </details>
        <details class="copy-body">
          <summary>{copy.bind.label}</summary>
          <div class="action-menu">
            <button type="button" data-copy="markdown" onClick={copyRequest.send.with({ kind: "markdown" })}>Markdownでコピー</button>
            <button type="button" data-copy="scrapbox" onClick={copyRequest.send.with({ kind: "scrapbox" })}>Scrapboxでコピー</button>
          </div>
        </details>
      </div>,
    ),
    connect: ({ use, signal }) => {
      const bar = use(root);
      const feedback = use(actions);
      let timer = 0;
      let request = 0;
      signal.addEventListener("abort", () => clearTimeout(timer));
      use(copyRequest).handle(async ({ kind }) => {
        const id = ++request;
        clearTimeout(timer);
        const message = await use(props).copy(kind);
        if (signal.aborted || id !== request) return;
        feedback.show(message);
        timer = window.setTimeout(() => feedback.show("本文をコピー"), 1300);
      }, { signal });
      document.addEventListener("click", event => {
        const target = event.target as Element;
        for (const menu of document.querySelectorAll<HTMLDetailsElement>(".editor-actions details[open]")) {
          if (bar.contains(menu) && (!menu.contains(target) || target.closest("button"))) menu.open = false;
        }
      }, { signal });
    },
  };
};
