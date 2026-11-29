import type { EditorState } from "@codemirror/state";
import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

const words = new Intl.Segmenter(undefined, { granularity: "word" });

// offset を含むセグメントを返す。条件に合わなければ、直前で終わるセグメントを試す。
function segmentAt(segmenter: Intl.Segmenter, text: string, offset: number, accept: (segment: Intl.SegmentData) => boolean) {
  let previous: Intl.SegmentData | number | undefined;
  for (const segment of segmenter.segment(text)) {
    const end = segment.index + segment.segment.length;
    if (segment.index > offset) break;
    if (offset < end) return accept(segment) ? segment : previous as Intl.SegmentData | undefined;
    previous = end === offset && accept(segment) ? segment : undefined;
  }
  return previous as Intl.SegmentData | undefined;
}

// 行内の文字位置 offset にある単語の [from, to)。単語がなければ undefined。
export function wordAt(text: string, offset: number) {
  const segment = segmentAt(words, text, offset, s => !!s.isWordLike);
  return segment && { from: segment.index, to: segment.index + segment.segment.length };
}

// offset より後ろで最初に終わる単語の終端。なければ -1。
export function wordEndAfter(text: string, offset: number) {
  for (const segment of words.segment(text)) {
    const end = segment.index + segment.segment.length;
    if (segment.isWordLike && end > offset) return end;
  }
  return -1;
}

// offset より後ろで最初に始まる単語の始端。なければ -1。
export function wordStartAfter(text: string, offset: number) {
  for (const segment of words.segment(text)) {
    if (segment.isWordLike && segment.index > offset) return segment.index;
  }
  return -1;
}

// offset より前で最後に始まる単語の始端。なければ -1。
export function wordStartBefore(text: string, offset: number) {
  let found = -1;
  for (const segment of words.segment(text)) {
    if (segment.index >= offset) break;
    if (segment.isWordLike) found = segment.index;
  }
  return found;
}

// ツールバーの更新などで同じ位置を何度も引くので、文書(不変)ごとに結果を覚えておく。
const wordRanges = new WeakMap<object, Map<number, ReturnType<typeof EditorSelection.range> | undefined>>();

export function wordRangeAt(state: EditorState, position: number) {
  let cache = wordRanges.get(state.doc);
  if (!cache) wordRanges.set(state.doc, cache = new Map());
  if (cache.has(position)) return cache.get(position);
  const line = state.doc.lineAt(position);
  const word = wordAt(line.text, position - line.from);
  const range = word && EditorSelection.range(line.from + word.from, line.from + word.to);
  if (cache.size > 64) cache.clear();
  cache.set(position, range);
  return range;
}

// ダブルクリックとそのドラッグを、Intl.Segmenter の単語単位で選択する。
export const wordMouseSelection = EditorView.mouseSelectionStyle.of((view, event) => {
  if (event.button !== 0 || event.detail !== 2 || event.shiftKey) return null;
  const start = view.posAtCoords({ x: event.clientX, y: event.clientY });
  if (start == null) return null;
  const origin = wordRangeAt(view.state, start) ?? EditorSelection.cursor(start);
  const base = view.state.selection;
  return {
    get(current, _extend, multiple) {
      const at = view.posAtCoords({ x: current.clientX, y: current.clientY }, false);
      const target = wordRangeAt(view.state, at) ?? EditorSelection.cursor(at);
      const from = Math.min(origin.from, target.from);
      const to = Math.max(origin.to, target.to);
      const range = at < origin.from ? EditorSelection.range(to, from) : EditorSelection.range(from, to);
      return multiple ? base.addRange(range) : EditorSelection.create([range]);
    },
    update() {},
  };
});
