import { countMatches, describe } from "./search-count.ts";
import { root } from "./poetic-root.ts";
import { FindBar } from "./stanza/FindBar.tsx";
import { createFindStore, type FindOption } from "./store/find.ts";
import type { EditorView, Panel, ViewUpdate } from "@codemirror/view";
import { SearchQuery, closeSearchPanel, findNext, findPrevious, getSearchQuery, openSearchPanel, replaceAll, replaceNext, search, setSearchQuery } from "@codemirror/search";

const panels = new WeakMap<EditorView, FindPanel>();

class FindPanel implements Panel {
  view: EditorView;
  input: HTMLInputElement;
  replaceInput: HTMLInputElement;
  state = createFindStore();
  dom: HTMLElement;
  query: SearchQuery;
  private mounted: { stop(): void };

  constructor(view: EditorView) {
    this.view = view;
    this.dom = document.createElement("div");
    this.mounted = root.mount(FindBar, this.dom, {
      props: {
        state: this.state,
        toggleOption: ({ option }: { option: FindOption }) => {
          this.state.actions.toggleOption(option);
          this.commit();
          this.input.focus();
        },
        toggleReplace: () => this.showReplace(!this.state.get().replaceOpen, true),
        run: ({ name }: { name: string }) => this.run(name),
      },
    });
    const [input, replaceInput] = this.dom.querySelectorAll<HTMLInputElement>(".find-input");
    this.input = input!;
    this.replaceInput = replaceInput!;
    this.query = getSearchQuery(view.state);
    this.sync();
    this.dom.addEventListener("input", () => this.commit());
    this.dom.addEventListener("keydown", event => this.keydown(event));
    panels.set(view, this);
  }

  sync() {
    const { query } = this;
    if (this.input.value !== query.search) this.input.value = query.search;
    if (this.replaceInput.value !== query.replace) this.replaceInput.value = query.replace;
    this.state.actions.sync({ caseSensitive: query.caseSensitive, wholeWord: query.wholeWord, regexp: query.regexp });
    this.showCount();
  }

  showCount() {
    const { query } = this;
    this.state.actions.sync({
      count: describe(countMatches(this.view.state), query),
      invalid: Boolean(query.search) && !query.valid,
    });
  }

  commit() {
    const { caseSensitive, wholeWord, regexp } = this.state.get();
    const query = new SearchQuery({ search: this.input.value, replace: this.replaceInput.value, caseSensitive, wholeWord, regexp });
    // this.query は update() で更新する。先に代入すると update() が変化を検知できず、一致数が古いまま残る。
    if (!query.eq(this.query)) this.view.dispatch({ effects: setSearchQuery.of(query) });
  }

  showReplace(show = true, focus = false) {
    this.state.actions.setReplaceOpen(show);
    if (focus && show) this.replaceInput.focus();
  }

  run(name: string) {
    const { view } = this;
    if (name === "next") findNext(view);
    else if (name === "previous") findPrevious(view);
    else if (name === "replace") replaceNext(view);
    else if (name === "replace-all") replaceAll(view);
    else if (name === "close") {
      closeSearchPanel(view);
      view.focus();
    }
  }

  keydown(event: KeyboardEvent) {
    const mod = event.metaKey || event.ctrlKey;
    if (event.key === "Escape") {
      event.preventDefault();
      this.run("close");
    } else if (event.key === "Enter" && mod && event.altKey) {
      event.preventDefault();
      this.run("replace-all");
    } else if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      this.run(event.target === this.replaceInput ? "replace" : event.shiftKey ? "previous" : "next");
    } else if (mod && event.key.toLowerCase() === "g") {
      event.preventDefault();
      this.run(event.shiftKey ? "previous" : "next");
    } else if (mod && event.key.toLowerCase() === "f") {
      event.preventDefault();
      if (event.altKey) this.showReplace(true, true);
      else {
        this.input.focus();
        this.input.select();
      }
    }
  }

  // バーが開いたら検索欄にフォーカスし、入っている文字を選択する。
  mount() {
    this.input.select();
  }

  update(update: ViewUpdate) {
    const query = getSearchQuery(update.state);
    const changed = !query.eq(this.query);
    this.query = query;
    if (changed) this.sync();
    else if (update.docChanged || update.selectionSet) this.showCount();
  }

  destroy() {
    this.mounted.stop();
    panels.delete(this.view);
  }

  get top() {
    return true;
  }
}

export const searchExtension = search({ top: true, createPanel: (view: EditorView) => new FindPanel(view) });

export function openReplace(view: EditorView) {
  openSearchPanel(view);
  panels.get(view)?.showReplace(true, true);
  return true;
}

export const searchKeymap = [
  { key: "Mod-f", run: openSearchPanel, preventDefault: true },
  { key: "Mod-Alt-f", run: openReplace, preventDefault: true },
  { key: "Mod-g", run: findNext, shift: findPrevious, preventDefault: true },
  { key: "Escape", run: closeSearchPanel },
];
