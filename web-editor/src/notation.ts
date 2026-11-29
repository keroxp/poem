import { isolateHistory } from "@codemirror/commands";
import type { ChangeSet, EditorState, Range, Text } from "@codemirror/state";
import { StateEffect, Transaction } from "@codemirror/state";
import type { DecorationSet, EditorView, ViewUpdate } from "@codemirror/view";
import { Decoration, ViewPlugin, hoverTooltip } from "@codemirror/view";
import { automaticLinks } from "./inline.ts";
import { lineStyle, note } from "./note.ts";
import ruleSource from "./notation-rules.tsv?raw";

interface Rule { actual: string; replacement: string }
interface Finding extends Rule { from: number; to: number }
interface Baseline { doc: Text; decorations: DecorationSet }
interface Line { text: string; from: number; to: number }

const byActual = new Map<string, Decoration>(ruleSource.trimEnd().split("\n").map(line => {
  const [actual, replacement] = line.split("\t") as [string, string];
  const rule: Rule = { actual, replacement };
  return [actual, Decoration.mark({ class: "notation-warning", rule })];
}));
const variants = new RegExp([...byActual.keys()].map(RegExp.escape).join("|"), "gu");
const showFindings = StateEffect.define<DecorationSet>();
const batchSize = 100;

function inspectLine(state: EditorState, line: Line, findings: Range<Decoration>[]) {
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
    for (const name of ["code", "link", "ruby"] as const) {
      inline[name].between(from, to, (markFrom, markTo) => {
        if (markFrom < to && markTo > from) protectedText = true;
      });
    }
    if (!protectedText) findings.push(byActual.get(actual)!.range(from, to));
  } while ((match = variants.exec(line.text)));
}

function scanRange(doc: Text, baseline: Baseline | undefined, changes: ChangeSet | undefined) {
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

function fixButton(plugin: { activate(finding: Finding, replace: boolean): void }, finding: Finding) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "notation-fix";
  button.textContent = "修正";
  button.setAttribute("aria-label", `「${finding.actual}」を「${finding.replacement}」に修正`);
  button.addEventListener("click", () => plugin.activate(finding, true));
  return button;
}

const notation = ViewPlugin.fromClass(class {
  decorations: DecorationSet = Decoration.none;
  timer: ReturnType<typeof setTimeout> | undefined;
  shown = 0;
  view: EditorView;
  status = document.querySelector<HTMLElement>("#notation-status")!;
  list = document.querySelector<HTMLElement>("#notation-findings")!;
  more = document.querySelector<HTMLButtonElement>("#notation-more")!;
  count = document.querySelector<HTMLElement>("#notation-count")!;
  baseline: Baseline | undefined;
  changes: ChangeSet | undefined;
  cursor!: ReturnType<DecorationSet["iter"]>;

  constructor(view: EditorView) {
    this.view = view;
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
    const findings: Range<Decoration>[] = [];
    const lines = from < to ? state.doc.iterRange(from, to) : null;
    let offset = from;
    const run = () => {
      if (this.view.compositionStarted) return;
      const deadline = performance.now() + 6;
      for (let part = lines?.next(); part && !part.done; part = lines!.next()) {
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

  update(update: ViewUpdate) {
    const before = update.startState.field(note), after = update.state.field(note);
    if (update.docChanged || before.rows !== after.rows ||
        (["code", "link", "ruby"] as const).some(mark => before.inline[mark] !== after.inline[mark])) {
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

  render(message: string) {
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
      const finding: Finding = { ...value!.spec.rule, from, to };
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
    if (focus) (first?.firstElementChild as HTMLElement | undefined)?.focus();
  }

  activate(finding: Finding, replace: boolean) {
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
    let finding: Finding | undefined;
    plugin?.decorations.between(position, position, (from, to, mark) => {
      if ((position > from || side > 0) && (position < to || side < 0)) finding = { ...mark.spec.rule, from, to };
    });
    if (!finding || view.compositionStarted) return null;
    const found = finding;
    return {
      pos: found.from,
      end: found.to,
      above: true,
      create() {
        const dom = document.createElement("div");
        dom.className = "notation-tooltip";
        dom.append(`${found.actual} → ${found.replacement}`, fixButton(plugin!, found));
        return { dom };
      },
    };
  }, { hideOnChange: true }),
];
