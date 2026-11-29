import { isolateHistory } from "@codemirror/commands";
import { StateEffect, Transaction } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, hoverTooltip } from "@codemirror/view";
import { automaticLinks } from "./inline.js";
import { lineStyle, note } from "./note.js";
import ruleSource from "./notation-rules.tsv?raw";

const byActual = new Map(ruleSource.trimEnd().split("\n").map(line => {
  const [actual, replacement] = line.split("\t");
  const rule = { actual, replacement };
  return [actual, Decoration.mark({ class: "notation-warning", rule })];
}));
const variants = new RegExp([...byActual.keys()].map(RegExp.escape).join("|"), "gu");
const showFindings = StateEffect.define();
const batchSize = 100;

function inspectLine(state, line, findings) {
  variants.lastIndex = 0;
  let match = variants.exec(line.text);
  if (!match) return;
  const { rows, inline } = state.field(note);
  if (lineStyle(rows, line.from).kind !== "text") return;
  const urls = [...automaticLinks(state, line)];
  do {
    const [actual] = match;
    const from = line.from + match.index, to = from + actual.length;
    let protectedText = urls.some(url => url.from < to && url.to > from);
    for (const name of ["code", "link", "ruby"]) {
      inline[name].between(from, to, (markFrom, markTo) => {
        if (markFrom < to && markTo > from) protectedText = true;
      });
    }
    if (!protectedText) findings.push(byActual.get(actual).range(from, to));
  } while ((match = variants.exec(line.text)));
}

function scanRange(doc, baseline, changes) {
  if (!baseline || !changes || changes.empty) {
    return { from: doc.line(1).to + 1, to: doc.length, retained: Decoration.none };
  }
  let oldFrom = baseline.doc.length, oldTo = 0, from = doc.length, to = 0;
  changes.iterChangedRanges((fromA, toA, fromB, toB) => {
    oldFrom = Math.min(oldFrom, baseline.doc.lineAt(fromA).from);
    oldTo = Math.max(oldTo, baseline.doc.lineAt(toA).to);
    from = Math.min(from, doc.lineAt(fromB).from);
    to = Math.max(to, doc.lineAt(toB).to);
  });
  const retained = baseline.decorations.update({
    filterFrom: oldFrom,
    filterTo: oldTo,
    filter: (start, end) => start >= oldTo || end <= oldFrom,
  }).map(changes);
  return { from: Math.max(from, doc.line(1).to + 1), to, retained };
}

function fixButton(plugin, finding) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "notation-fix";
  button.textContent = "修正";
  button.setAttribute("aria-label", `「${finding.actual}」を「${finding.replacement}」に修正`);
  button.addEventListener("click", () => plugin.activate(finding, true));
  return button;
}

const notation = ViewPlugin.fromClass(class {
  decorations = Decoration.none;
  timer = 0;
  shown = 0;

  constructor(view) {
    this.view = view;
    this.status = document.querySelector("#notation-status");
    this.list = document.querySelector("#notation-findings");
    this.more = document.querySelector("#notation-more");
    this.count = document.querySelector("#notation-count");
    this.count.textContent = "";
    this.more.onclick = () => this.appendFindings(true);
    this.schedule();
  }

  schedule() {
    clearTimeout(this.timer);
    this.decorations = Decoration.none;
    this.render("確認中…");
    this.timer = setTimeout(() => this.scan(), 180);
  }

  scan() {
    if (this.view.compositionStarted) return;
    const state = this.view.state;
    const { from, to, retained } = scanRange(state.doc, this.baseline, this.changes);
    const findings = [];
    const lines = from < to ? state.doc.iterRange(from, to) : null;
    let offset = from;
    const run = () => {
      if (this.view.compositionStarted) return;
      const deadline = performance.now() + 6;
      for (let part = lines?.next(); part && !part.done; part = lines.next()) {
        const end = offset + part.value.length;
        if (!part.lineBreak) inspectLine(state, { text: part.value, from: offset, to: end }, findings);
        offset = end;
        if (performance.now() >= deadline) {
          this.timer = setTimeout(run, 0);
          return;
        }
      }
      this.view.dispatch({ effects: showFindings.of(retained.update({ add: findings })) });
    };
    run();
  }

  update(update) {
    const before = update.startState.field(note), after = update.state.field(note);
    if (update.docChanged || before.rows !== after.rows ||
        ["code", "link", "ruby"].some(mark => before.inline[mark] !== after.inline[mark])) {
      if (this.baseline && update.docChanged && update.transactions.every(tr => !tr.effects.length)) {
        this.changes = this.changes ? this.changes.compose(update.changes) : update.changes;
      } else {
        this.baseline = undefined;
        this.changes = undefined;
      }
      this.schedule();
    }
    for (const transaction of update.transactions) {
      for (const effect of transaction.effects) {
        if (!effect.is(showFindings)) continue;
        this.decorations = effect.value;
        this.baseline = { doc: update.state.doc, decorations: this.decorations };
        this.changes = undefined;
        const count = this.decorations.size;
        this.count.textContent = count ? count.toLocaleString("ja") : "";
        this.render(count ? `${count.toLocaleString("ja")}件の指摘` : "指摘はありません");
      }
    }
  }

  render(message) {
    if (this.status.textContent !== message) this.status.textContent = message;
    this.list.replaceChildren();
    this.shown = 0;
    this.cursor = this.decorations.iter();
    this.appendFindings();
  }

  appendFindings(focus = false) {
    const end = Math.min(this.shown + batchSize, this.decorations.size);
    const fragment = document.createDocumentFragment();
    while (this.shown < end) {
      const { value, from, to } = this.cursor;
      const finding = { ...value.spec.rule, from, to };
      this.cursor.next();
      this.shown++;
      const item = document.createElement("li");
      const jump = document.createElement("button");
      const line = this.view.state.doc.lineAt(finding.from).number;
      jump.type = "button";
      jump.className = "notation-jump";
      jump.textContent = `${finding.actual} → ${finding.replacement}`;
      const location = document.createElement("span");
      location.textContent = `${line}行`;
      jump.append(location);
      jump.addEventListener("click", () => this.activate(finding, false));
      item.append(jump, fixButton(this, finding));
      fragment.append(item);
    }
    const first = fragment.firstElementChild;
    this.list.append(fragment);
    this.more.hidden = this.shown >= this.decorations.size;
    if (focus) first?.firstElementChild.focus();
  }

  activate(finding, replace) {
    const { view } = this;
    if (view.compositionStarted || view.plugin(notation) !== this) return;
    const { from, to, replacement } = finding;
    let valid = false;
    this.decorations.between(from, to, (start, end, mark) => {
      if (start === from && end === to && mark.spec.rule.actual === finding.actual) valid = true;
    });
    if (!valid) return;
    const range = { anchor: from, head: replace ? from + replacement.length : to };
    view.dispatch({
      selection: range,
      scrollIntoView: true,
      ...(replace && {
        changes: { from, to, insert: replacement },
        annotations: [Transaction.userEvent.of("input.replace"), isolateHistory.of("full")],
      }),
    });
    view.focus();
  }

  destroy() {
    clearTimeout(this.timer);
    this.more.onclick = null;
  }
}, {
  decorations: plugin => plugin.decorations,
  eventHandlers: {
    compositionend() {
      this.schedule();
    },
  },
});

export const notationCheck = [
  notation,
  hoverTooltip((view, position, side) => {
    const plugin = view.plugin(notation);
    let finding;
    plugin?.decorations.between(position, position, (from, to, mark) => {
      if ((position > from || side > 0) && (position < to || side < 0)) finding = { ...mark.spec.rule, from, to };
    });
    if (!finding || view.compositionStarted) return null;
    return {
      pos: finding.from,
      end: finding.to,
      above: true,
      create() {
        const dom = document.createElement("div");
        dom.className = "notation-tooltip";
        dom.append(`${finding.actual} → ${finding.replacement}`, fixButton(plugin, finding));
        return { dom };
      },
    };
  }, { hideOnChange: true }),
];
