import { isolateHistory } from "@codemirror/commands";
import type { ChangeSet, EditorState, Range, Text } from "@codemirror/state";
import { StateEffect, Transaction } from "@codemirror/state";
import type { DecorationSet, EditorView, ViewUpdate } from "@codemirror/view";
import { Decoration, ViewPlugin, hoverTooltip } from "@codemirror/view";
import { activeEditor } from "./active-editor.ts";
import { findingsStore, type FindingRow } from "./store/findings.ts";
import { note } from "./note.ts";
import type { Finding, Rule, LineSpan } from "./notation-findings.ts";
import { checkable, checkableLine, followFindings, isShown, lineSpans, listedFinding, recheckFindings, restyledRanges, scanPlan, urlsIn } from "./notation-findings.ts";
import { notationRules } from "./notation-config.ts";
import { ruleMatcher } from "./notation-rules.ts";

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
// 再検査やペイン切り替えで、押下中の修正ボタンが別の指摘に使い回されないようにする。
let nextFindingKey = 0;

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
  view: EditorView;
  findings: Finding[] = [];
  // 前回の検査結果と、それ以降の文書の変更・検査し直す範囲(現在の文書の位置)。
  baseline: DecorationSet | undefined;
  changes: ChangeSet | undefined;
  dirty: LineSpan[] = [];
  // 一覧を作った時点の指摘と、それ以降の編集。一覧の項目はその時点の位置を持つ。
  listed: DecorationSet = Decoration.none;
  shownChanges: ChangeSet | undefined;
  cursor!: ReturnType<DecorationSet["iter"]>;
  matcher = buildMatcher(notationRules.rules);
  unsubscribe: () => void;
  // 分割したペインでは、校正パネルには操作中のエディタの結果だけを出す。ほかのエディタは状況だけ覚えておく。
  message = "確認中…";

  constructor(view: EditorView) {
    this.view = view;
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
      this.dirty = [];
      this.render("確認中…");
      this.view.dispatch({});
      this.schedule();
    });
    this.schedule();
  }

  get active() { return activeEditor() === this.view; }

  schedule() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.scan(), 180);
  }

  scan() {
    if (this.view.compositionStarted) return;
    const state = this.view.state;
    const { spans, retained } = scanPlan(state.doc, this.baseline, this.changes, this.dirty);
    const findings: Range<Decoration>[] = [];
    const { matcher } = this;
    let index = 0;
    let lines: ReturnType<Text["iterRange"]> | null = null;
    let offset = 0;
    const run = () => {
      if (this.view.compositionStarted) return;
      const deadline = performance.now() + 6;
      while (matcher && index < spans.length) {
        if (!lines) {
          lines = state.doc.iterRange(spans[index]![0], spans[index]![1]);
          offset = spans[index]![0];
        }
        for (let part = lines.next(); !part.done; part = lines.next()) {
          const end = offset + part.value.length;
          if (!part.lineBreak) inspectLine(matcher, state, { text: part.value, from: offset, to: end }, findings);
          offset = end;
          if (performance.now() >= deadline) {
            this.timer = setTimeout(run, 0);
            return;
          }
        }
        lines = null;
        index++;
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
      // 検査し直す範囲は、文書が変わった範囲と、行の種類・装飾が変わった範囲(新しい文書の位置)。
      const { doc } = update.state;
      const restyled = restyledRanges(before, after, update.changes);
      const edited: LineSpan[] = [];
      update.changes.iterChangedRanges((_fromA, _toA, fromB, toB) => { edited.push([fromB, toB]); });
      // 行の種類やインラインの装飾が変わったら、もう対象でない指摘をすぐ外す。
      this.decorations = recheckFindings(this.decorations, update.state, lineSpans(doc, restyled));
      // 前回の結果を引き継ぐので、以前の範囲は今回の文書の位置へずらしてから足す。
      const moved = this.dirty.map(([from, to]): LineSpan => [update.changes.mapPos(from, -1), update.changes.mapPos(to, 1)]);
      this.dirty = lineSpans(doc, [...moved, ...edited, ...restyled]);
      if (this.baseline) this.changes = this.changes ? this.changes.compose(update.changes) : update.changes;
      this.message = "確認中…";
      if (this.active) findingsStore.actions.checking();
      this.schedule();
    }
    for (const transaction of update.transactions) {
      for (const effect of transaction.effects) {
        if (!effect.is(showFindings)) continue;
        this.decorations = effect.value;
        this.baseline = this.decorations;
        this.changes = undefined;
        this.dirty = [];
        const count = this.decorations.size;
        this.render(count ? `${count.toLocaleString("ja")}件の指摘` : "指摘はありません");
      }
    }
  }

  render(message: string) {
    this.message = message;
    if (!this.active) return;
    // 再検査時に広げた一覧を維持するのは500件まで。
    const keep = Math.min(this.findings.length, batchSize * 5);
    this.findings = [];
    this.listed = this.decorations;
    this.shownChanges = undefined;
    this.cursor = this.listed.iter();
    this.appendFindings(Math.max(batchSize, keep));
  }

  appendFindings(count = batchSize) {
    if (!this.active) return;
    const end = Math.min(this.findings.length + count, this.listed.size);
    const rows: FindingRow[] = this.findings.length ? findingsStore.get().rows.slice() : [];
    while (this.findings.length < end) {
      const { value, from, to } = this.cursor;
      const finding: Finding = { ...value!.spec.rule, from, to };
      this.cursor.next();
      const line = this.view.state.doc.lineAt(listedFinding(finding, this.shownChanges).from).number;
      rows.push({
        key: String(nextFindingKey++),
        index: this.findings.length,
        text: `${finding.actual} → ${finding.replacement}`,
        location: `${line}行`,
        fixLabel: `「${finding.actual}」を「${finding.replacement}」に修正`,
      });
      this.findings.push(finding);
    }
    findingsStore.actions.show(rows, this.listed.size, this.message);
  }

  activateRow(index: number, replace: boolean) {
    const finding = this.findings[index];
    if (finding) this.activate(listedFinding(finding, this.shownChanges), replace);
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
  }
}, {
  decorations: plugin => plugin.decorations,
  eventHandlers: {
    compositionend() {
      this.schedule();
    },
  },
});

// setState が旧プラグインを破棄し、新しいプラグインを登録した後に呼ぶ。
export function refreshFindings(view: EditorView) {
  const plugin = view.plugin(notation);
  if (plugin) plugin.render(plugin.message);
}

// 操作のたびに現在の文書のプラグインを引き直す。タブ切り替えで同じビューのプラグインも入れ替わる。
export const findingCommands = {
  jump(index: number) { activeEditor()?.plugin(notation)?.activateRow(index, false); },
  fix(index: number) { activeEditor()?.plugin(notation)?.activateRow(index, true); },
  more() { activeEditor()?.plugin(notation)?.appendFindings(); },
};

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
