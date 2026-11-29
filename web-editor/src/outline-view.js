import { EditorView } from "@codemirror/view";
import { note } from "./note.js";

const itemLimit = 1000;

// 見出し(ルートの通常行)を、本文の先頭から順に取り出す。先頭行はタイトルなので含めない。
export function collectHeadings(state) {
  const marked = new Set();
  state.field(note).rows.between(0, state.doc.length, from => { marked.add(from); });
  const headings = [];
  let from = 0, number = 1;
  for (const text of state.doc.iterLines()) {
    if (number > 1 && !marked.has(from) && text.trim()) headings.push({ line: number, from, text: text.trim() });
    from += text.length + 1;
    number++;
  }
  return headings;
}

export function installOutlineView(view) {
  const root = document.documentElement;
  const list = document.querySelector(".outline-list");
  const empty = document.querySelector(".outline-empty");
  let headings = [];
  let frame = 0;
  let timer = 0;
  let dirty = true;
  let shownKey = "";

  const open = () => root.dataset.rightOpen === "true";

  function mark() {
    const line = view.state.doc.lineAt(view.state.selection.main.head).number;
    let current = -1;
    headings.forEach((heading, index) => { if (heading.line <= line) current = index; });
    list.querySelector("[aria-current]")?.removeAttribute("aria-current");
    list.children[current]?.querySelector("button")?.setAttribute("aria-current", "true");
  }

  function render() {
    frame = 0;
    if (!open()) return;
    if (dirty) {
      dirty = false;
      headings = collectHeadings(view.state);
      const shown = headings.slice(0, itemLimit);
      // 見出しの文字が変わらない編集では、ボタンを作り直さない。
      const key = shown.map(heading => heading.text).join("\n");
      if (key !== shownKey) list.replaceChildren(...shown.map((heading, index) => {
        const item = document.createElement("li");
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = heading.text;
        button.title = heading.text;
        button.addEventListener("click", () => {
          const at = Math.min(headings[index]?.from ?? heading.from, view.state.doc.length);
          view.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: "start", yMargin: 24 }) });
          view.focus();
        });
        item.append(button);
        return item;
      }));
      shownKey = key;
      empty.hidden = headings.length > 0;
    }
    mark();
  }

  const schedule = () => { if (!frame) frame = requestAnimationFrame(render); };
  // 編集のたびに全体を走査しないよう、本文の変更は少し待ってまとめる。
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(schedule, 200);
  };
  new MutationObserver(schedule).observe(root, { attributes: true, attributeFilter: ["data-right-open"] });

  return {
    // 文書が変わった・書き換わったとき。
    refresh() { dirty = true; shownKey = ""; schedule(); },
    update(update) {
      if (!open()) {
        if (update.docChanged) dirty = true;
        return;
      }
      if (update.docChanged || update.transactions.some(tr => tr.effects.length)) {
        dirty = true;
        later();
      } else if (update.selectionSet) schedule();
    },
  };
}
