import { countMatches, describe } from "./search-count.ts";
import { root } from "./poetic-root.ts";
import { FindBar, type FindFields } from "./stanza/FindBar.tsx";
import { createFindStore, type FindOption } from "./store/find.ts";
import type { EditorView, Panel, ViewUpdate } from "@codemirror/view";
import { SearchQuery, closeSearchPanel, findNext, findPrevious, getSearchQuery, openSearchPanel, replaceAll, replaceNext, search, setSearchQuery } from "@codemirror/search";

const panels = new WeakMap<EditorView, FindPanel>();

class FindPanel implements Panel {
  view: EditorView;
  private fields!: FindFields;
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
        connectFields: fields => { this.fields = fields; },
        input: () => this.commit(),
        openReplace: () => this.showReplace(),
        toggleOption: ({ option }: { option: FindOption }) => {
          this.state.actions.toggleOption(option);
          this.commit();
          this.fields.focusSearch();
        },
        toggleReplace: () => this.showReplace(!this.state.get().replaceOpen),
        run: ({ name }: { name: string }) => this.run(name),
      },
    });
    this.query = getSearchQuery(view.state);
    this.sync();
    panels.set(view, this);
  }

  sync() {
    const { query } = this;
    this.fields.sync(query);
    this.state.actions.sync({ caseSensitive: query.caseSensitive, wholeWord: query.wholeWord, regexp: query.regexp });
    this.showCount();
  }

  showCount() {
    clearTimeout(this.countTimer);
    const { query } = this;
    this.state.actions.sync({
      count: describe(countMatches(this.view.state), query),
      invalid: Boolean(query.search) && !query.valid,
    });
  }

  commit() {
    const { caseSensitive, wholeWord, regexp } = this.state.get();
    const query = new SearchQuery({ ...this.fields.read(), caseSensitive, wholeWord, regexp });
    // this.query は update() で更新する。先に代入すると update() が変化を検知できず、一致数が古いまま残る。
    if (!query.eq(this.query)) this.view.dispatch({ effects: setSearchQuery.of(query) });
  }

  showReplace(show = true) {
    this.state.actions.setReplaceOpen(show);
    if (show) this.fields.focusReplace();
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

  // バーが開いたら検索欄にフォーカスし、入っている文字を選択する。
  mount() {
    this.fields.focusSearch(true);
  }

  update(update: ViewUpdate) {
    const query = getSearchQuery(update.state);
    const changed = !query.eq(this.query);
    this.query = query;
    if (changed) this.sync();
    // 入力中は文書全体の数え直しを遅らせて、打鍵を止めない。選択の移動だけなら覚えた位置で済む。
    // 置換ボタンの結果はすぐ反映する。
    else if (update.docChanged) {
      if (update.transactions.some(tr => tr.isUserEvent("input.replace"))) this.showCount();
      else this.countLater();
    }
    else if (update.selectionSet) this.showCount();
  }

  private countTimer: ReturnType<typeof setTimeout> | undefined;

  private countLater() {
    clearTimeout(this.countTimer);
    this.countTimer = setTimeout(() => this.showCount(), 150);
  }

  destroy() {
    clearTimeout(this.countTimer);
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
  panels.get(view)?.showReplace();
  return true;
}

export const searchKeymap = [
  { key: "Mod-f", run: openSearchPanel, preventDefault: true },
  { key: "Mod-Alt-f", run: openReplace, preventDefault: true },
  { key: "Mod-g", run: findNext, shift: findPrevious, preventDefault: true },
  { key: "Escape", run: closeSearchPanel },
];
