import { isolateHistory } from "@codemirror/commands";
import type { ChangeSet, EditorState, Range, Text } from "@codemirror/state";
import { StateEffect, Transaction } from "@codemirror/state";
import type { DecorationSet, EditorView, ViewUpdate } from "@codemirror/view";
import { Decoration, ViewPlugin, hoverTooltip } from "@codemirror/view";
import { isActiveEditor, onActiveEditor } from "./active-editor.ts";
import { note } from "./note.ts";
import type { Finding, Rule } from "./notation-findings.ts";
import { checkable, checkableLine, followFindings, isShown, listedFinding, recheckFindings, urlsIn } from "./notation-findings.ts";
import { notationRules } from "./notation-config.ts";
import { ruleMatcher } from "./notation-rules.ts";

interface Baseline { doc: Text; decorations: DecorationSet }
interface Line { text: string; from: number; to: number }

interface Matcher { pattern: RegExp; marks: Map<string, Decoration> }

function buildMatcher(rules: Rule[]): Matcher | null {
  const matcher = ruleMatcher(rules);
  if (!matcher) return null;
  const marks = new Map([...matcher.rules].map(([actual, rule]) =>
    [actual, Decoration.mark({ class: "notation-warning", rule })]));
  return { pattern: matcher.pattern, marks };
}

const showFindings = StateEffect.define<DecorationSet>();
const batchSize = 100;

function inspectLine(matcher: Matcher, state: EditorState, line: Line, findings: Range<Decoration>[]) {
  const variants = matcher.pattern;
  variants.lastIndex = 0;
  let match = variants.exec(line.text);
  if (!match) return;
  if (!checkableLine(state, line)) return;
  const urls = urlsIn(state, line);
  do {
    const [actual] = match;
    const from = line.from + match.index, to = from + actual.length;
    if (checkable(state, urls, from, to)) findings.push(matcher.marks.get(actual)!.range(from, to));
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

function fixButton(finding: Finding, fix: () => void) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "notation-fix list-row-action";
  button.textContent = "修正";
  button.setAttribute("aria-label", `「${finding.actual}」を「${finding.replacement}」に修正`);
  button.addEventListener("click", fix);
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
  // 一覧を作った時点の指摘と、それ以降の編集。一覧の項目はその時点の位置を持つ。
  listed: DecorationSet = Decoration.none;
  shownChanges: ChangeSet | undefined;
  cursor!: ReturnType<DecorationSet["iter"]>;
  matcher = buildMatcher(notationRules.rules);
  unsubscribe: () => void;
  // 分割したペインでは、校正パネルには操作中のエディタの結果だけを出す。ほかのエディタは状況だけ覚えておく。
  message = "確認中…";
  stopListening: () => void;

  constructor(view: EditorView) {
    this.view = view;
    this.stopListening = onActiveEditor(active => { if (active === this.view) this.show(); });
    // 設定でルールが変わったら、文書全体を新しいルールで検査し直す。
    this.unsubscribe = notationRules.subscribe(() => {
      this.matcher = buildMatcher(notationRules.rules);
      // 再検査が終わるまで、無効にした・置換後を変えたルールの指摘から修正できないよう先に外す。
      const { matcher } = this;
      this.decorations = this.decorations.update({
        filter: (_from, _to, mark) => matcher?.marks.get(mark.spec.rule.actual)?.spec.rule.replacement === mark.spec.rule.replacement,
      });
      this.baseline = undefined;
      this.changes = undefined;
      this.render("確認中…");
      this.view.dispatch({});
      this.schedule();
    });
    if (isActiveEditor(view)) this.show();
    this.schedule();
    this.schedule();
  }

  get active() { return isActiveEditor(this.view); }

  // パネルをこのエディタの内容で描き直す。
  show() {
    this.more.onclick = () => this.appendFindings(true);
    this.updateCount();
    this.render(this.message);
  }

  updateCount() {
    const count = this.decorations.size;
    this.count.textContent = count ? count.toLocaleString("ja") : "";
  }

  schedule() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.scan(), 180);
  }

  scan() {
    if (this.view.compositionStarted) return;
    const state = this.view.state;
    const { from, to, retained } = scanRange(state.doc, this.baseline, this.changes);
    const findings: Range<Decoration>[] = [];
    const { matcher } = this;
    const lines = matcher && from < to ? state.doc.iterRange(from, to) : null;
    let offset = from;
    const run = () => {
      if (this.view.compositionStarted) return;
      const deadline = performance.now() + 6;
      for (let part = lines?.next(); part && !part.done; part = lines!.next()) {
        const end = offset + part.value.length;
        if (!part.lineBreak) inspectLine(matcher!, state, { text: part.value, from: offset, to: end }, findings);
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
      // 編集のたびに指摘を消すと波線がチラつくので、再検査が終わるまでは
      // 直前の結果を編集に追従させて表示し続ける。
      if (update.docChanged) {
        this.shownChanges = this.shownChanges ? this.shownChanges.compose(update.changes) : update.changes;
        this.decorations = followFindings(this.decorations, update.changes);
      }
      // 行の種類やインラインの装飾が変わったら、もう対象でない指摘をすぐ外す。
      if (!update.docChanged || update.transactions.some(tr => tr.effects.length)) {
        this.decorations = recheckFindings(this.decorations, update.state);
      }
      // 再検査を差分で済ませられるのは、文書の変更だけの取引が続いたときに限る。
      if (this.baseline && update.docChanged && update.transactions.every(tr => !tr.effects.length)) {
        this.changes = this.changes ? this.changes.compose(update.changes) : update.changes;
      } else {
        this.baseline = undefined;
        this.changes = undefined;
      }
      this.setStatus("確認中…");
      this.schedule();
    }
    for (const transaction of update.transactions) {
      for (const effect of transaction.effects) {
        if (!effect.is(showFindings)) continue;
        this.decorations = effect.value;
        this.baseline = { doc: update.state.doc, decorations: this.decorations };
        this.changes = undefined;
        const count = this.decorations.size;
        if (this.active) this.updateCount();
        this.render(count ? `${count.toLocaleString("ja")}件の指摘` : "指摘はありません");
      }
    }
  }

  setStatus(message: string) {
    this.message = message;
    if (this.active && this.status.textContent !== message) this.status.textContent = message;
  }

  render(message: string) {
    this.setStatus(message);
    if (!this.active) return;
    // 再検査のたびに一覧が先頭へ戻らないよう、表示済みの件数まで作り直す。
    // 広げた件数が多いと入力が止まるたびに重くなるので、作り直すのは一定の件数までにする。
    const keep = Math.min(this.shown, batchSize * 5);
    this.list.replaceChildren();
    this.shown = 0;
    this.listed = this.decorations;
    this.shownChanges = undefined;
    this.cursor = this.listed.iter();
    this.appendFindings(false, Math.max(batchSize, keep));
  }

  appendFindings(focus = false, count = batchSize) {
    if (!this.active) return;
    const end = Math.min(this.shown + count, this.listed.size);
    const fragment = document.createDocumentFragment();
    while (this.shown < end) {
      const { value, from, to } = this.cursor;
      const finding: Finding = { ...value!.spec.rule, from, to };
      this.cursor.next();
      this.shown++;
      const item = document.createElement("li");
      item.className = "list-row";
      const jump = document.createElement("button");
      const line = this.view.state.doc.lineAt(listedFinding(finding, this.shownChanges).from).number;
      jump.type = "button";
      jump.className = "notation-jump list-row-main";
      const label = document.createElement("span");
      label.className = "list-row-label";
      label.textContent = `${finding.actual} → ${finding.replacement}`;
      jump.title = label.textContent;
      const location = document.createElement("span");
      location.className = "list-row-meta";
      location.textContent = `${line}行`;
      jump.append(label, location);
      jump.addEventListener("click", () => this.activate(listedFinding(finding, this.shownChanges), false));
      item.append(jump, fixButton(finding, () => this.activate(listedFinding(finding, this.shownChanges), true)));
      fragment.append(item);
    }
    const first = fragment.firstElementChild;
    this.list.append(fragment);
    this.more.hidden = this.shown >= this.listed.size;
    if (focus) (first?.firstElementChild as HTMLElement | undefined)?.focus();
  }

  /** finding は現在の文書の位置で渡す。 */
  activate(finding: Finding, replace: boolean) {
    const { view } = this;
    if (view.compositionStarted || view.plugin(notation) !== this) return;
    if (!isShown(this.decorations, finding)) return;
    const { from, to, replacement } = finding;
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
    this.unsubscribe();
    this.stopListening();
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
        dom.append(`${found.actual} → ${found.replacement}`, fixButton(found, () => plugin!.activate(found, true)));
        return { dom };
      },
    };
  }, { hideOnChange: true }),
];
