import { SearchQuery, closeSearchPanel, findNext, findPrevious, getSearchQuery, openSearchPanel, replaceAll, replaceNext, search, setSearchQuery } from "@codemirror/search";

const countLimit = 10000;
const panels = new WeakMap();

// 一致数と、選択中の一致が何番目かを数える。大きな文書では countLimit で打ち切る。
export function countMatches(state) {
  const query = getSearchQuery(state);
  if (!query.search || !query.valid) return { total: 0, index: 0, capped: false };
  const { from, to } = state.selection.main;
  let total = 0, index = 0;
  const cursor = query.getCursor(state);
  for (let next = cursor.next(); !next.done; next = cursor.next()) {
    total++;
    if (next.value.from === from && next.value.to === to) index = total;
    if (total >= countLimit) return { total, index, capped: true };
  }
  return { total, index, capped: false };
}

function describe({ total, index, capped }, query) {
  if (!query.search) return "";
  if (!query.valid) return "正規表現が正しくありません";
  if (!total) return "見つかりません";
  const count = capped ? `${total}+` : String(total);
  return index ? `${index} / ${count}` : `${count}件`;
}

function element(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

const option = (name, label, title) =>
  element("button", { type: "button", class: "find-option", "data-option": name, title, "aria-label": title, "aria-pressed": "false" }, label);
const action = (name, label, title) =>
  element("button", { type: "button", class: "find-action", "data-action": name, title, "aria-label": title }, label);

class FindPanel {
  constructor(view) {
    this.view = view;
    this.input = element("input", { class: "find-input", type: "text", placeholder: "検索", "aria-label": "検索", "main-field": "true", spellcheck: "false" });
    this.replaceInput = element("input", { class: "find-input", type: "text", placeholder: "置換後", "aria-label": "置換後の文字列", spellcheck: "false" });
    this.count = element("span", { class: "find-count", role: "status", "aria-live": "polite" });
    this.toggle = element("button", { type: "button", class: "find-toggle", title: "置換を表示（⌥⌘F）", "aria-label": "置換を表示", "aria-expanded": "false" }, "›");
    this.replaceRow = element("div", { class: "find-row find-replace-row", hidden: "" },
      this.replaceInput, action("replace", "置換", "置換して次へ（Enter）"), action("replace-all", "すべて置換", "すべて置換（⌥⌘Enter）"));
    this.dom = element("div", { class: "find-bar", role: "search" },
      element("div", { class: "find-row" },
        this.toggle, this.input,
        option("caseSensitive", "Aa", "大文字と小文字を区別"), option("wholeWord", "ab", "単語単位で検索"), option("regexp", ".*", "正規表現"),
        this.count,
        action("previous", "↑", "前の一致（⇧⌘G）"), action("next", "↓", "次の一致（⌘G）"), action("close", "×", "閉じる（Esc）")),
      this.replaceRow);
    this.query = getSearchQuery(view.state);
    this.sync();
    this.dom.addEventListener("input", () => this.commit());
    this.dom.addEventListener("click", event => this.click(event));
    this.dom.addEventListener("keydown", event => this.keydown(event));
    panels.set(view, this);
  }

  sync() {
    const { query } = this;
    if (this.input.value !== query.search) this.input.value = query.search;
    if (this.replaceInput.value !== query.replace) this.replaceInput.value = query.replace;
    for (const node of this.dom.querySelectorAll("[data-option]")) node.setAttribute("aria-pressed", String(query[node.dataset.option]));
    this.showCount();
  }

  showCount() {
    const { query } = this;
    this.count.textContent = describe(countMatches(this.view.state), query);
    this.input.toggleAttribute("aria-invalid", Boolean(query.search) && !query.valid);
  }

  commit() {
    const options = Object.fromEntries([...this.dom.querySelectorAll("[data-option]")]
      .map(node => [node.dataset.option, node.getAttribute("aria-pressed") === "true"]));
    const query = new SearchQuery({ search: this.input.value, replace: this.replaceInput.value, ...options });
    if (!query.eq(this.query)) {
      this.query = query;
      this.view.dispatch({ effects: setSearchQuery.of(query) });
    }
  }

  showReplace(show = true, focus = false) {
    this.replaceRow.hidden = !show;
    this.toggle.setAttribute("aria-expanded", String(show));
    this.toggle.textContent = show ? "⌄" : "›";
    if (focus && show) this.replaceInput.focus();
  }

  click(event) {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.dataset.option) {
      button.setAttribute("aria-pressed", String(button.getAttribute("aria-pressed") !== "true"));
      this.commit();
      this.input.focus();
    } else if (button === this.toggle) {
      this.showReplace(this.replaceRow.hidden, true);
    } else {
      this.run(button.dataset.action);
    }
  }

  run(name) {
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

  keydown(event) {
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

  update(update) {
    const query = getSearchQuery(update.state);
    const changed = !query.eq(this.query);
    this.query = query;
    if (changed) this.sync();
    else if (update.docChanged || update.selectionSet) this.showCount();
  }

  destroy() {
    panels.delete(this.view);
  }

  get top() {
    return true;
  }
}

export const searchExtension = search({ top: true, createPanel: view => new FindPanel(view) });

export function openReplace(view) {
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
