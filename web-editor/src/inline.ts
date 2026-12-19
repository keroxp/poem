import type { EditorState, RangeSet, RangeValue } from "@codemirror/state";
import { EditorSelection } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { wordRangeAt } from "./words.ts";
import type { InlineSets, Mark, MarkValue } from "./note.ts";
import { editInline, inlineAt, marks, note, setTyping, styleAt, typingValue, writeInline } from "./note.ts";

// コード行は保存形式が装飾を持たないので、装飾の操作・表示の対象にしない。
const isCode = (state: EditorState, number: number) => styleAt(state, number).kind === "code";

type InlineSet = InlineSets[Mark];
interface Part { from: number; to: number }
interface Removal { mark: Mark; from: number; to: number; doc: unknown; inline: InlineSets }

// 選択した範囲の、コード行を除いた行ごとの部分。装飾の種類によらないので、状態ごとに1回だけ求める。
const bodyParts = new WeakMap<EditorState, readonly Part[]>();

function selectedBodyParts(state: EditorState): readonly Part[] {
  const cached = bodyParts.get(state);
  if (cached) return cached;
  const { doc, selection } = state;
  const { rows } = state.field(note);
  const parts: Part[] = [];
  for (const range of selection.ranges) {
    if (range.empty) continue;
    // コード行は範囲全体を1回たどって集める(行ごとに styleAt を引かない)。
    const code = new Set<number>();
    rows.between(doc.lineAt(range.from).from, range.to, (at, _end, value) => { if (value.style.kind === "code") code.add(at); });
    const last = doc.lineAt(range.to).number;
    for (let n = Math.max(2, doc.lineAt(range.from).number); n <= last; n++) {
      const line = doc.line(n);
      if (code.has(line.from)) continue;
      const from = Math.max(range.from, line.from), to = Math.min(range.to, line.to);
      if (from < to) parts.push({ from, to });
    }
  }
  bodyParts.set(state, parts);
  return parts;
}

function selectedParts(state: EditorState, mark: Mark) {
  const { doc, selection } = state;
  const selected = selectedBodyParts(state);
  if (selected.length) return selected;
  const parts: Part[] = [];
  // カーソルだけのときも、装飾の範囲の途中なら、その範囲全体を対象にして解除できる。
  // 装飾がなければ、単語の途中の単語全体を対象にする(Word などと同じ)。
  // 範囲や単語の端、単語の外では、次に入力する文字の装飾を切り替える。
  const { head } = selection.main;
  if (selection.ranges.length === 1 && selection.main.empty && isCode(state, doc.lineAt(head).number)) return parts;
  const run = selection.ranges.length === 1 && selection.main.empty && doc.lineAt(head).number > 1
    ? inlineAt(state.field(note).inline[mark], head) : undefined;
  if (run?.value && run.from < head) return [{ from: run.from, to: run.to }];
  const word = selection.ranges.length === 1 && selection.main.empty && doc.lineAt(head).number > 1
    ? wordRangeAt(state, head) : undefined;
  if (word && word.from < head && head < word.to) parts.push({ from: word.from, to: word.to });
  return parts;
}

function covered(set: InlineSet, { from, to }: Part) {
  let length = 0;
  set.between(from, to, (a, b) => { length += Math.min(to, b) - Math.max(from, a); });
  return length === to - from;
}

// すべての部分が装飾で覆われているか。部分ごとに between を呼ばず、装飾を1回たどって数える。
function allCovered(set: InlineSet, parts: readonly Part[]) {
  if (parts.length === 1) return covered(set, parts[0]!);
  const lengths = new Array<number>(parts.length).fill(0);
  let index = 0;
  set.between(parts[0]!.from, parts[parts.length - 1]!.to, (a, b) => {
    while (index < parts.length && parts[index]!.to <= a) index++;
    for (let k = index; k < parts.length && parts[k]!.from < b; k++) {
      lengths[k]! += Math.min(parts[k]!.to, b) - Math.max(parts[k]!.from, a);
    }
  });
  return parts.every((part, k) => lengths[k] === part.to - part.from);
}

// ツールバーに表示する状態。選択範囲がすべてその装飾なら true、カーソルだけなら次に入力する文字の装飾。
export function markActive(state: EditorState, mark: Mark) {
  const parts = selectedParts(state, mark);
  if (parts.length) return allCovered(state.field(note).inline[mark], parts);
  const { main } = state.selection;
  if (isCode(state, state.doc.lineAt(main.head).number)) return false;
  return main.empty && Boolean(typingValue(state, mark, main.head));
}

// カーソルだけで装飾を解除した直後に同じボタンを押すと、解除した範囲をそのまま戻せる。
// 文書や装飾が変わった(または別の場所へ移った)後は通常の動作に戻る。
const removals = new WeakMap<EditorView, Removal>();

export function format(view: EditorView, mark: Mark) {
  if (view.compositionStarted) return false;
  const { state } = view;
  const { doc, selection } = state;
  const { inline, typing } = state.field(note);
  const caretOnly = selection.ranges.length === 1 && selection.main.empty;
  const removed = removals.get(view);
  removals.delete(view);
  if (caretOnly && removed && removed.mark === mark && removed.doc === doc && removed.inline === inline) {
    const { head } = selection.main;
    if (removed.from <= head && head <= removed.to) {
      return editInline(view, state.changes([]), { ...inline, [mark]: writeInline(inline[mark], removed.from, removed.to, true) } as InlineSets);
    }
  }
  const parts = selectedParts(state, mark);

  if (!parts.length) {
    const { main } = selection;
    if (main.empty && doc.lineAt(main.head).number > 1 && !isCode(state, doc.lineAt(main.head).number)) {
      const present = typingValue(state, mark, main.head);
      view.dispatch({ effects: setTyping.of({ ...typing, [mark]: present ? undefined : true }) });
    }
    return true;
  }

  const set = inline[mark];
  const remove = allCovered(set, parts);
  const updated = parts.reduce((ranges, { from, to }) => writeInline(ranges, from, to, remove ? undefined : true), set);
  editInline(view, state.changes([]), { ...inline, [mark]: updated } as InlineSets);
  if (remove && caretOnly) {
    const [{ from, to }] = parts;
    removals.set(view, { mark, from, to, doc: view.state.doc, inline: view.state.field(note).inline });
  }
  return true;
}

// 選択範囲(または1つのルビ範囲)の読みを書き込む。空なら取り除く。
export function saveRuby(view: EditorView, { from, to }: Part, reading: string) {
  const { inline } = view.state.field(note);
  return editInline(view, view.state.changes([]), { ...inline, ruby: writeInline(inline.ruby, from, to, reading || undefined) });
}

export function rubyContext(view: EditorView) {
  const { state } = view;
  if (view.compositionStarted || state.selection.ranges.length !== 1) return null;
  let { from, to } = state.selection.main;
  const line = state.doc.lineAt(from);
  if (line.number === 1 || to > line.to || isCode(state, line.number)) return null;
  const existing = inlineAt(state.field(note).inline.ruby, from);
  if (existing?.value && existing.to > from) ({ from, to } = existing);
  else if (from === to) {
    const word = wordRangeAt(state, from);
    if (!word) return null;
    ({ from, to } = word);
  }
  return { from, to, base: state.doc.sliceString(from, to), reading: typeof existing?.value === "string" ? existing.value : "" };
}

const kanji = /^[\u3400-\u9fff\uf900-\ufaff々〆ヶ]+$/u;
const kanjiEnd = /[\u3400-\u9fff\uf900-\ufaff々〆ヶ]$/u;

// コピー用の文字列。ルビは 親文字《よみ》(親文字が漢字だけでないとき、または直前が漢字のときは ｜ 付き)、
// 強調(傍点)は 《《文字》》 で表す。他の装飾は本文のまま。
export function serializeRange(state: EditorState, from: number, to: number) {
  const { inline } = state.field(note);
  const { doc } = state;
  const out: string[] = [];
  for (let n = doc.lineAt(from).number; n <= doc.lineAt(to).number; n++) {
    const line = doc.line(n);
    const start = Math.max(from, line.from), end = Math.min(to, line.to);
    let text = "";
    if (n === 1 || start >= end || isCode(state, n)) {
      text = doc.sliceString(start, end);
    } else {
      const spans = (set: InlineSet, keep: (value: MarkValue) => unknown) => {
        const found: { from: number; to: number; value: MarkValue }[] = [];
        set.between(start, end, (a, b, value) => {
          if (keep(value.value)) found.push({ from: Math.max(a, start), to: Math.min(b, end), value: value.value });
        });
        return found;
      };
      const rubies = spans(inline.ruby, Boolean);
      const dots = spans(inline.emphasis, Boolean);
      const plain = (a: number, b: number) => {
        let result = "", at = a;
        for (const dot of dots) {
          const x = Math.max(dot.from, a), y = Math.min(dot.to, b);
          if (x >= y) continue;
          result += doc.sliceString(at, x) + "《《" + doc.sliceString(x, y) + "》》";
          at = y;
        }
        return result + doc.sliceString(at, b);
      };
      let at = start;
      for (const ruby of rubies) {
        text += plain(at, ruby.from);
        const base = doc.sliceString(ruby.from, ruby.to);
        const before = doc.sliceString(Math.max(line.from, ruby.from - 1), ruby.from);
        text += (kanji.test(base) && !kanjiEnd.test(before) ? "" : "｜") + base + "《" + ruby.value + "》";
        at = ruby.to;
      }
      text += plain(at, end);
    }
    out.push(text);
  }
  return out.join("\n");
}

export function linkAddress(address: string) {
  const text = address.trim();
  if (/\s/u.test(text) || !/^https?:\/\//i.test(text)) return null;
  try {
    const url = new URL(text);
    return url.hostname ? url : null;
  } catch {
    return null;
  }
}

// Markdown の相対リンクは文書に書かれたまま保持し、アプリの URL を基準に解決しない。
export function relativeMarkdownLink(address: string) {
  const text = address.trim();
  if (!text || /^(?:[a-z][a-z\d+.\-]*:|\/\/)|[\\<>\u0000-\u001f]/i.test(text)) return null;
  return { href: text };
}

function overlaps(set: RangeSet<RangeValue>, start: number, end: number) {
  let found = false;
  set.between(start, end, (from, to) => { if (from < end && to > start) found = true; });
  return found;
}

export function* automaticLinks(state: EditorState, line: { from: number; text: string }, from = line.from, to = line.from + line.text.length) {
  if (!/https?:\/\//i.test(line.text)) return;
  const { inline } = state.field(note);
  const pattern = /https?:\/\/[^\s<>"'、。！？「」『』【】]+/gi;
  // Start at the preceding word boundary when CodeMirror clips a very long line.
  let start = Math.max(0, from - line.from);
  while (start > 0 && !/\s/.test(line.text[start - 1]!)) start--;
  pattern.lastIndex = start;
  for (let match; (match = pattern.exec(line.text)) && line.from + match.index < to;) {
    let text = match[0].replace(/[.,;:!?]+$/, "");
    let parens = text.split(")").length - text.split("(").length;
    let brackets = text.split("]").length - text.split("[").length;
    while (text.endsWith(")") && parens > 0 || text.endsWith("]") && brackets > 0) {
      if (text.endsWith(")")) parens--;
      else brackets--;
      text = text.slice(0, -1);
    }
    const start = line.from + match.index, end = start + text.length;
    if (end < from || overlaps(inline.code, start, end) || overlaps(inline.link, start, end)) continue;
    const address = linkAddress(text);
    if (address) yield { from: start, to: end, value: address.href };
  }
}

export function linkContext(view: EditorView) {
  if (view.compositionStarted || view.state.selection.ranges.length !== 1) return null;
  const { state } = view;
  const { main } = state.selection;
  const line = state.doc.lineAt(main.from);
  if (line.number === 1 || main.to > line.to || styleAt(state, line.number).kind === "code") return null;
  const { link } = state.field(note).inline;
  const contains = (occurrence: { from: number; to: number; value?: unknown } | undefined) => occurrence && occurrence.value && main.from >= occurrence.from && main.to <= occurrence.to;
  const current = inlineAt(link, main.from);
  const previous = main.empty && main.from > line.from ? inlineAt(link, main.from - 1) : undefined;
  const existing = [current, previous].find(contains) ??
    Array.from(automaticLinks(state, line, main.from, main.to + 1)).find(contains);
  const { from, to } = existing ?? main;
  const value = existing?.value;
  return { from, to, label: state.doc.sliceString(from, to), address: typeof value === "string" ? value : "" };
}

export function saveLink(view: EditorView, context: { from: number; to: number; label: string }, label: string, url: { href: string } | null) {
  if (context.from === context.to && !url) return;
  const { state } = view;
  const { from, to } = context;
  const old = state.field(note).inline;
  const changes = state.changes(label === context.label ? [] : { from, to, insert: label });
  const end = from + label.length;
  const inline = Object.fromEntries(marks.map(mark => [mark, old[mark].map(changes)])) as InlineSets;
  if (label !== context.label && from < to) {
    // Editing a label keeps the formatting of its first character.
    for (const mark of marks) {
      if (mark === "link" || mark === "ruby") continue;
      const value = inlineAt(old[mark], from)?.value;
      inline[mark] = writeInline(inline[mark], from, end, value);
    }
  }
  inline.link = writeInline(inline.link, from, end, url ? url.href : false);
  editInline(view, changes, inline, EditorSelection.cursor(end));
}
