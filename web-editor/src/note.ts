import { invertedEffects, isolateHistory } from "@codemirror/commands";
import type { ChangeSpec, EditorState, SelectionRange } from "@codemirror/state";
import { EditorSelection, MapMode, RangeSet, RangeValue, StateEffect, StateField, Text } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

export const marks = ["bold", "italic", "underline", "strike", "code", "emphasis", "ruby", "link"] as const;
export type Mark = typeof marks[number];
export type MarkValue = boolean | string;
export type RowKind = "text" | "quote" | "code" | "heading" | (string & {});
// level は見出し(kind: "heading")の段階。1 がいちばん大きい。見出しは階層0だけに置く。
// lang はコード行だけが持つ、コードブロックの言語名。同じブロックの行はそろえる。
export interface RowStyle { kind: RowKind; depth: number; number?: number | undefined; level?: number | undefined; lang?: string | undefined }
export const headingLevels = [1, 2, 3] as const;
/** アウトラインのトピック。新しく作るトピックは見出し1にする。 */
export const topicStyle: RowStyle = { kind: "heading", depth: 0, level: 1 };
export interface Span { mark: Mark; from: number; to: number; value: MarkValue }
export interface Row { text: string; style?: RowStyle; spans?: Span[] }
export type InlineSets = Record<Mark, RangeSet<InlineStyle>>;
export type Typing = Partial<Record<Mark, MarkValue | undefined>>;
export interface NoteData { rows: RangeSet<LineStyle>; inline: InlineSets; typing?: Typing | undefined }

const fromMarks = <T>(make: (mark: Mark) => T) =>
  Object.fromEntries(marks.map(mark => [mark, make(mark)])) as Record<Mark, T>;

export const plain: RowStyle = { kind: "text", depth: 0 };

class LineStyle extends RangeValue {
  point = true;
  startSide = -1;
  endSide = -1;
  mapMode = MapMode.TrackBefore;
  style: RowStyle;

  constructor(style: RowStyle) {
    super();
    this.style = style;
  }
}

export class InlineStyle extends RangeValue {
  startSide = 1;
  endSide = -1;
  value: MarkValue;

  constructor(value: MarkValue) {
    super();
    this.value = value;
  }

  eq(other: RangeValue) {
    return other instanceof InlineStyle && this.value === other.value;
  }
}

const empty: NoteData = { rows: RangeSet.empty, inline: fromMarks(() => RangeSet.empty) };
export const setNote = StateEffect.define<NoteData>();
export const setTyping = StateEffect.define<Typing | undefined>();

export function lineStyle(rows: RangeSet<LineStyle>, from: number): RowStyle {
  if (from === 0) return plain;
  let style = plain;
  rows.between(from, from, (start, _end, value) => {
    if (start === from) style = value.style;
  });
  return style;
}

export function styleAt(state: EditorState, number: number) {
  return lineStyle(state.field(note).rows, state.doc.line(number).from);
}

export function lineSelection(state: EditorState): [number, number] {
  const { doc, selection: { main } } = state;
  return [doc.lineAt(main.from).number, doc.lineAt(Math.max(main.from, main.to - 1)).number];
}

function rowMarker(style: RowStyle, at: number) {
  return style.depth || style.kind !== "text" ? [new LineStyle(style).range(at)] : [];
}

export function inlineAt(set: RangeSet<InlineStyle>, position: number) {
  let found: { from: number; to: number; value: MarkValue } | undefined;
  set.between(position, position, (from, to, value) => {
    if (from <= position && to > position) found = { from, to, value: value.value };
  });
  return found;
}

export function writeInline(set: RangeSet<InlineStyle>, from: number, to: number, value: MarkValue | undefined) {
  if (from >= to) return set;
  // Join adjacent equal runs so repeated typing keeps one range.
  set.between(from, to, (start, end, current) => {
    if (value !== undefined && current.value === value) {
      from = Math.min(from, start);
      to = Math.max(to, end);
    }
  });
  const add: ReturnType<InlineStyle["range"]>[] = [];
  set.between(from, to, (start, end, current) => {
    if (start < from && end > from) add.push(current.range(start, from));
    if (end > to && start < to) add.push(current.range(to, end));
  });
  if (value !== undefined) add.push(new InlineStyle(value).range(from, to));
  return set.update({
    filterFrom: from,
    filterTo: to,
    filter: (start, end, current) => current.value === value ? end < from || start > to : end <= from || start >= to,
    add,
    sort: true,
  });
}

export function typingValue(state: EditorState, mark: Mark, position: number): MarkValue | undefined {
  const { inline, typing } = state.field(note);
  const line = state.doc.lineAt(position);
  if (line.number === 1 || (mark === "link" && styleAt(state, line.number).kind === "code")) return undefined;
  if (typing && mark in typing) return typing[mark];
  if (position === line.from) return undefined;
  const run = inlineAt(inline[mark], position - 1);
  // リンクとルビは、末尾に続けて入力した文字へは広がらない。
  return (mark === "link" || mark === "ruby") && run?.value && run.to === position ? undefined : run?.value;
}

const noteField = StateField.define<NoteData>({
  create: () => empty,
  update(previous, tr) {
    // A command supplies the finished metadata. History replays snapshots in reverse order.
    const snapshot = tr.effects.findLast(effect => effect.is(setNote));
    if (snapshot) return snapshot.value;
    let typing = previous.typing;
    for (const effect of tr.effects) {
      if (effect.is(setTyping)) typing = effect.value;
    }
    if (!tr.docChanged) {
      // 次に入力する文字の装飾は、カーソルが動いたときだけ忘れる。同じ位置への選択の通知(フォーカスやDOMの読み直し)では消さない。
      if (tr.selection && !tr.selection.eq(tr.startState.selection)) typing = undefined;
      return typing === previous.typing ? previous : { ...previous, typing };
    }

    let rows = previous.rows.map(tr.changes);
    const inline = fromMarks(mark => previous.inline[mark].map(tr.changes));
    const newStarts = new Set<number>();
    const rowAdds: ReturnType<LineStyle["range"]>[] = [];
    // 検索の置換では、置換後の文字は置換前の最初の文字の装飾を引き継ぐ(リンクとルビは引き継がない)。
    const replacing = tr.isUserEvent("input.replace");
    tr.changes.iterChanges((from, to, start, end, inserted) => {
      if (start === end) return;
      if (inserted.lines > 1) {
        // Paste continues the current depth and kind. Enter handles outline transitions.
        const line = tr.startState.doc.lineAt(from);
        const { kind, depth, lang } = lineStyle(previous.rows, line.from);
        if (rows.size || kind !== "text" || depth) {
          // 見出しは貼り付けた続きの行へ引き継がない(続きは通常の段落にする)。
          const marker = (kind !== "text" && kind !== "heading") || depth
            ? new LineStyle(kind === "code" && lang ? { kind, depth, lang } : { kind, depth }) : null;
          let at = start;
          const lines = inserted.iterLines();
          for (let part = lines.next(); !part.done; part = lines.next()) {
            if (at > start) {
              newStarts.add(at);
              if (marker) rowAdds.push(marker.range(at));
            }
            at += part.value.length + 1;
          }
        }
      }
      if (tr.isUserEvent("input.paste") || tr.isUserEvent("input.drop")) return;
      for (const mark of marks) {
        if (!previous.inline[mark].size && !(previous.typing && mark in previous.typing)) continue;
        const value = replacing && from < to
          ? mark === "link" || mark === "ruby" ? undefined : inlineAt(previous.inline[mark], from)?.value
          : typingValue(tr.startState, mark, from);
        if (value !== undefined || inline[mark].size) inline[mark] = writeInline(inline[mark], start, end, value);
      }
    }, true);
    if (newStarts.size) {
      rows = rows.update({
        filter: start => !newStarts.has(start),
        add: rowAdds,
        sort: true,
      });
    }
    return { rows, inline, typing: tr.newDoc.lineAt(tr.newSelection.main.head).number ===
      tr.startState.doc.lineAt(tr.startState.selection.main.head).number ? typing : undefined };
  },
});

export const note = noteField;

// 文書の種類。どちらも見出し・段落・リストを使う。outline は見出し(トピック)の下に項目を育てる編集をし、prose は通常の文章として書く。
// 行の種類・文字装飾・ファイル形式は同じで、アウトライン固有の編集動作だけが変わる。
export type NoteMode = "outline" | "prose";
export const noteModes: readonly NoteMode[] = ["outline", "prose"];
export const setMode = StateEffect.define<NoteMode>();

// 文書の種類は取り消し履歴に入れない(noteHistory で反転させない)。切り替えは各ペインと正本へ別途写す。
export const noteMode = StateField.define<NoteMode>({
  create: () => "outline",
  update(mode, tr) {
    for (const effect of tr.effects) if (effect.is(setMode)) mode = effect.value;
    return mode;
  },
});

/** 状態の文書の種類。noteMode を持たない状態(テストなど)は outline。 */
export const modeOf = (state: EditorState): NoteMode => state.field(noteMode, false) ?? "outline";

export const noteHistory = invertedEffects.of(tr => {
  const before = tr.startState.field(note);
  const after = tr.state.field(note);
  return before.rows !== after.rows || marks.some(mark => before.inline[mark] !== after.inline[mark])
    ? [setNote.of(before)] : [];
});

export function createNote(rows: Row[]) {
  const lineRanges: ReturnType<LineStyle["range"]>[] = [];
  const inline = fromMarks(() => [] as ReturnType<InlineStyle["range"]>[]);
  let at = 0;
  for (const row of rows) {
    lineRanges.push(...rowMarker(row.style ?? plain, at));
    for (const span of row.spans ?? []) {
      inline[span.mark].push(new InlineStyle(span.value).range(at + span.from, at + span.to));
    }
    at += row.text.length + 1;
  }
  return {
    doc: Text.of(rows.map(row => row.text)),
    extension: note.init(() => ({
      rows: RangeSet.of(lineRanges),
      inline: fromMarks(mark => RangeSet.of(inline[mark], true)),
    })),
  };
}

export function readRow(state: EditorState, number: number): Required<Row> {
  const { from, to, text } = state.doc.line(number);
  const { rows, inline } = state.field(note);
  const spans: Span[] = [];
  for (const mark of marks) {
    inline[mark].between(from, to, (start, end, value) => {
      const a = Math.max(start, from), b = Math.min(end, to);
      if (a < b) spans.push({ mark, from: a - from, to: b - from, value: value.value });
    });
  }
  return { text, style: lineStyle(rows, from), spans };
}

// 行ごとに範囲の集合を引き直さず、各集合を1回だけたどって行へ振り分ける(長い文書の保存で使う)。
export function readRows(state: EditorState, from: number, to: number): Required<Row>[] {
  if (to <= from) return [];
  const { doc } = state;
  const { rows, inline } = state.field(note);
  const start = doc.line(from).from, end = doc.line(to - 1).to;
  const styles = new Map<number, RowStyle>();
  rows.between(start, end, (at, _end, value) => { styles.set(at, value.style); });
  const spans: Span[][] = Array.from({ length: to - from }, () => []);
  for (const mark of marks) {
    inline[mark].between(start, end, (a, b, value) => {
      for (let line = doc.lineAt(Math.max(a, start)); ; line = doc.line(line.number + 1)) {
        const x = Math.max(a, line.from), y = Math.min(b, line.to);
        if (x < y) spans[line.number - from]!.push({ mark, from: x - line.from, to: y - line.from, value: value.value });
        if (line.number >= to - 1 || b <= line.to + 1) break;
      }
    });
  }
  return spans.map((list, index) => {
    const line = doc.line(from + index);
    return { text: line.text, style: line.from === 0 ? plain : styles.get(line.from) ?? plain, spans: list };
  });
}

export function sliceRow<T extends Row>(row: T, from: number, to = row.text.length): T {
  return {
    ...row,
    text: row.text.slice(from, to),
    spans: (row.spans ?? []).flatMap(span => {
      const start = Math.max(from, span.from), end = Math.min(to, span.to);
      return start < end ? [{ ...span, from: start - from, to: end - from }] : [];
    }),
  };
}

export function selectionOffsets(state: EditorState, first: number): [number, number] {
  const start = state.doc.line(first).from;
  return [state.selection.main.anchor - start, state.selection.main.head - start];
}

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff;

export function replaceRows(view: EditorView, first: number, after: number, replacement: Row[], offsets: [number, number] = [0, 0]) {
  const { state } = view;
  const { doc } = state;
  const metadata = state.field(note);
  const start = first <= doc.lines ? doc.line(first).from : doc.length;
  const end = after <= doc.lines ? doc.line(after).from : doc.length;
  const prependBreak = first > doc.lines;
  const removeLastBreak = replacement.length === 0 && first > 1 && after > doc.lines;
  const from = removeLastBreak ? start - 1 : start;
  const insert = (prependBreak ? "\n" : "") + replacement.map(row => row.text).join("\n") +
    (after <= doc.lines && replacement.length ? "\n" : "");
  // 行全体を置き換えず、前後の一致部分を除いた差分だけを変更にする。行全体を置き換えると、
  // 範囲内の位置がすべて「編集された」扱いになり、校正の指摘などが改行のたびに付け直されてチラつく。
  // 行の種類とインライン装飾は範囲内を消してから付け直すので、差分を小さくしても結果は変わらない。
  const current = doc.sliceString(from, end);
  const shorter = Math.min(current.length, insert.length);
  let prefix = 0, suffix = 0;
  while (prefix < shorter && current[prefix] === insert[prefix]) prefix++;
  while (suffix < shorter - prefix && current[current.length - 1 - suffix] === insert[insert.length - 1 - suffix]) suffix++;
  // サロゲートペアの途中で変更範囲を切らない。
  if (prefix && isHighSurrogate(current.charCodeAt(prefix - 1))) prefix--;
  if (suffix && isLowSurrogate(current.charCodeAt(current.length - suffix))) suffix--;
  const changes = state.changes(current === insert ? [] : {
    from: from + prefix,
    to: end - suffix,
    insert: insert.slice(prefix, insert.length - suffix),
  });
  let rows = metadata.rows.update({
    filterFrom: start,
    filterTo: end,
    filter: at => at < start || at > end || (at === end && prependBreak),
  }).map(changes);
  const inline = fromMarks(mark => writeInline(metadata.inline[mark], start, end, undefined).map(changes));

  const rowAdds: ReturnType<LineStyle["range"]>[] = [];
  const inlineAdds = fromMarks(() => [] as ReturnType<InlineStyle["range"]>[]);
  const anchor = start + Number(prependBreak);
  let at = anchor;
  // コード行が同じ階層のコードブロックの続きになるときは、そのブロックの言語にそろえる。
  // ブロックの言語は先頭行の言語で決まる(保存・ハイライト・セレクトとも)ので、行ごとに食い違わないようにする。
  const withLang = ({ lang: _, ...style }: RowStyle, lang: string | undefined): RowStyle => lang ? { ...style, lang } : style;
  const sameCode = (a: RowStyle, b: RowStyle) => a.kind === "code" && b.kind === "code" && a.depth === b.depth;
  const above = first > 1 && !prependBreak ? styleAt(state, first - 1) : prependBreak ? styleAt(state, doc.lines) : plain;
  const styles: RowStyle[] = [];
  let previous = above;
  for (const row of replacement) {
    let style = row.style ?? plain;
    if (sameCode(style, previous) && previous.lang !== style.lang) style = withLang(style, previous.lang);
    styles.push(style);
    previous = style;
  }
  // 言語のないコード行が、言語のあるブロックの真上に付いて新しい先頭になるときは、下のブロックの言語を引き継ぐ。
  // そうしないと、ブロックの言語(先頭行の言語)が消え、保存でも失われる。
  const below = after <= doc.lines ? styleAt(state, after) : plain;
  if (below.lang && styles.length && sameCode(styles.at(-1)!, below)) {
    let run = styles.length - 1;
    while (run > 0 && sameCode(styles[run - 1]!, below)) run--;
    const joinsAbove = run === 0 && sameCode(above, below);
    if (!joinsAbove && styles.slice(run).every(style => !style.lang)) {
      for (let i = run; i < styles.length; i++) styles[i] = withLang(styles[i]!, below.lang);
    }
  }
  for (const [index, row] of replacement.entries()) {
    const style = styles[index]!;
    rowAdds.push(...rowMarker(style, at));
    for (const span of row.spans ?? []) {
      inlineAdds[span.mark].push(new InlineStyle(span.value).range(at + span.from, at + span.to));
    }
    at += row.text.length + 1;
  }
  if (after <= doc.lines) rowAdds.push(...rowMarker(styleAt(state, after), start + insert.length));
  rows = rows.update({ add: rowAdds });
  for (const mark of marks) inline[mark] = inline[mark].update({ add: inlineAdds[mark], sort: true });
  const limit = changes.newLength;
  const position = (delta: number) => Math.min(limit, Math.max(0, anchor + delta));
  view.dispatch({
    changes,
    selection: EditorSelection.range(position(offsets[0]), position(offsets[1])),
    effects: setNote.of({ rows, inline }),
    annotations: isolateHistory.of("full"),
    scrollIntoView: true,
    userEvent: "input",
  });
  return true;
}

export function editInline(view: EditorView, changes: ChangeSpec, inline: InlineSets, selection?: { anchor: number; head?: number } | SelectionRange) {
  const { rows } = view.state.field(note);
  const changeSet = view.state.changes(changes);
  view.dispatch({
    changes: changeSet,
    selection,
    effects: setNote.of({ rows: rows.map(changeSet), inline }),
    annotations: isolateHistory.of("full"),
    scrollIntoView: true,
    userEvent: "input",
  });
  return true;
}

// 文字は変えずに、first から after の手前までの行の種類と階層を書き換える。
export function restyleRows(view: EditorView, first: number, after: number, map: (style: RowStyle, number: number) => RowStyle) {
  const { state } = view;
  const metadata = state.field(note);
  const lines = Array.from({ length: after - first }, (_, index) => state.doc.line(first + index));
  const starts = new Set(lines.map(line => line.from));
  const rows = metadata.rows.update({
    filter: at => !starts.has(at),
    add: lines.flatMap(line => rowMarker(map(lineStyle(metadata.rows, line.from), line.number), line.from)),
    sort: true,
  });
  view.dispatch({ effects: setNote.of({ ...metadata, rows }), annotations: isolateHistory.of("full"), userEvent: "input" });
  return true;
}
