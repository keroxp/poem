import { invertedEffects, isolateHistory } from "@codemirror/commands";
import { EditorSelection, MapMode, RangeSet, RangeValue, StateEffect, StateField, Text } from "@codemirror/state";

export const marks = ["bold", "italic", "underline", "strike", "code", "emphasis", "ruby", "link"];
export const plain = { kind: "text", depth: 0 };

class LineStyle extends RangeValue {
  point = true;
  startSide = -1;
  endSide = -1;
  mapMode = MapMode.TrackBefore;

  constructor(style) {
    super();
    this.style = style;
  }
}

class InlineStyle extends RangeValue {
  startSide = 1;
  endSide = -1;

  constructor(value) {
    super();
    this.value = value;
  }

  eq(other) {
    return this.value === other.value;
  }
}

const empty = { rows: RangeSet.empty, inline: Object.fromEntries(marks.map(mark => [mark, RangeSet.empty])) };
export const setNote = StateEffect.define();
export const setTyping = StateEffect.define();

export function lineStyle(rows, from) {
  if (from === 0) return plain;
  let style = plain;
  rows.between(from, from, (start, _end, value) => {
    if (start === from) style = value.style;
  });
  return style;
}

export function styleAt(state, number) {
  return lineStyle(state.field(note).rows, state.doc.line(number).from);
}

export function lineSelection(state) {
  const { doc, selection: { main } } = state;
  return [doc.lineAt(main.from).number, doc.lineAt(Math.max(main.from, main.to - 1)).number];
}

function rowMarker(style, at) {
  return style.depth || style.kind !== "text" ? [new LineStyle(style).range(at)] : [];
}

export function inlineAt(set, position) {
  let found;
  set.between(position, position, (from, to, value) => {
    if (from <= position && to > position) found = { from, to, value: value.value };
  });
  return found;
}

export function writeInline(set, from, to, value) {
  if (from >= to) return set;
  // Join adjacent equal runs so repeated typing keeps one range.
  set.between(from, to, (start, end, current) => {
    if (value !== undefined && current.value === value) {
      from = Math.min(from, start);
      to = Math.max(to, end);
    }
  });
  const add = [];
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

export function typingValue(state, mark, position) {
  const { inline, typing } = state.field(note);
  const line = state.doc.lineAt(position);
  if (line.number === 1 || (mark === "link" && styleAt(state, line.number).kind === "code")) return undefined;
  if (typing && mark in typing) return typing[mark];
  if (position === line.from) return undefined;
  const run = inlineAt(inline[mark], position - 1);
  // リンクとルビは、末尾に続けて入力した文字へは広がらない。
  return (mark === "link" || mark === "ruby") && run?.value && run.to === position ? undefined : run?.value;
}

const noteField = StateField.define({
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
      if (tr.selection) typing = undefined;
      return typing === previous.typing ? previous : { ...previous, typing };
    }

    let rows = previous.rows.map(tr.changes);
    const inline = {};
    for (const mark of marks) inline[mark] = previous.inline[mark].map(tr.changes);
    const newStarts = new Set();
    const rowAdds = [];
    // 検索の置換では、置換後の文字は置換前の最初の文字の装飾を引き継ぐ(リンクとルビは引き継がない)。
    const replacing = tr.isUserEvent("input.replace");
    tr.changes.iterChanges((from, to, start, end, inserted) => {
      if (start === end) return;
      if (inserted.lines > 1) {
        // Paste continues the current depth and kind. Enter handles outline transitions.
        const line = tr.startState.doc.lineAt(from);
        const { kind, depth } = lineStyle(previous.rows, line.from);
        if (rows.size || kind !== "text" || depth) {
          const marker = kind !== "text" || depth ? new LineStyle({ kind, depth }) : null;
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

export const noteHistory = invertedEffects.of(tr => {
  const before = tr.startState.field(note);
  const after = tr.state.field(note);
  return before.rows !== after.rows || marks.some(mark => before.inline[mark] !== after.inline[mark])
    ? [setNote.of(before)] : [];
});

export function createNote(rows) {
  const lineRanges = [];
  const inline = Object.fromEntries(marks.map(mark => [mark, []]));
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
      inline: Object.fromEntries(marks.map(mark => [mark, RangeSet.of(inline[mark], true)])),
    })),
  };
}

export function readRow(state, number) {
  const { from, to, text } = state.doc.line(number);
  const { rows, inline } = state.field(note);
  const spans = [];
  for (const mark of marks) {
    inline[mark].between(from, to, (start, end, value) => {
      const a = Math.max(start, from), b = Math.min(end, to);
      if (a < b) spans.push({ mark, from: a - from, to: b - from, value: value.value });
    });
  }
  return { text, style: lineStyle(rows, from), spans };
}

export function readRows(state, from, to) {
  return Array.from({ length: to - from }, (_, index) => readRow(state, from + index));
}

export function sliceRow(row, from, to = row.text.length) {
  return {
    ...row,
    text: row.text.slice(from, to),
    spans: (row.spans ?? []).flatMap(span => {
      const start = Math.max(from, span.from), end = Math.min(to, span.to);
      return start < end ? [{ ...span, from: start - from, to: end - from }] : [];
    }),
  };
}

export function selectionOffsets(state, first) {
  const start = state.doc.line(first).from;
  return [state.selection.main.anchor - start, state.selection.main.head - start];
}

export function replaceRows(view, first, after, replacement, offsets = [0, 0]) {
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
  const changes = state.changes(doc.sliceString(from, end) === insert ? [] : { from, to: end, insert });
  let rows = metadata.rows.update({
    filterFrom: start,
    filterTo: end,
    filter: at => at < start || at > end || (at === end && prependBreak),
  }).map(changes);
  const inline = Object.fromEntries(marks.map(mark => [
    mark, writeInline(metadata.inline[mark], start, end, undefined).map(changes),
  ]));

  const rowAdds = [];
  const inlineAdds = Object.fromEntries(marks.map(mark => [mark, []]));
  const anchor = start + Number(prependBreak);
  let at = anchor;
  for (const row of replacement) {
    rowAdds.push(...rowMarker(row.style ?? plain, at));
    for (const span of row.spans ?? []) {
      inlineAdds[span.mark].push(new InlineStyle(span.value).range(at + span.from, at + span.to));
    }
    at += row.text.length + 1;
  }
  if (after <= doc.lines) rowAdds.push(...rowMarker(styleAt(state, after), start + insert.length));
  rows = rows.update({ add: rowAdds });
  for (const mark of marks) inline[mark] = inline[mark].update({ add: inlineAdds[mark], sort: true });
  const limit = changes.newLength;
  const position = delta => Math.min(limit, Math.max(0, anchor + delta));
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

export function editInline(view, changes, inline, selection) {
  const { rows } = view.state.field(note);
  view.dispatch({
    changes,
    selection,
    effects: setNote.of({ rows: rows.map(changes), inline }),
    annotations: isolateHistory.of("full"),
    scrollIntoView: true,
    userEvent: "input",
  });
  return true;
}
