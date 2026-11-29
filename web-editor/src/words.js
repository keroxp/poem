import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

const words = new Intl.Segmenter(undefined, { granularity: "word" });
const sentences = new Intl.Segmenter(undefined, { granularity: "sentence" });

// offset を含むセグメントを返す。条件に合わなければ、直前で終わるセグメントを試す。
function segmentAt(segmenter, text, offset, accept) {
  let previous;
  for (const segment of segmenter.segment(text)) {
    const end = segment.index + segment.segment.length;
    if (segment.index > offset) break;
    if (offset < end) return accept(segment) ? segment : previous;
    previous = end === offset && accept(segment) ? segment : undefined;
  }
  return previous;
}

// 行内の文字位置 offset にある単語の [from, to)。単語がなければ undefined。
export function wordAt(text, offset) {
  const segment = segmentAt(words, text, offset, s => s.isWordLike);
  return segment && { from: segment.index, to: segment.index + segment.segment.length };
}

// offset 以降で次に現れる単語の終端。単語がなければ行末まで。
export function nextWordEnd(text, offset) {
  for (const segment of words.segment(text)) {
    const end = segment.index + segment.segment.length;
    if (end > offset && segment.isWordLike) return end;
  }
  return text.length;
}

// 行内の文字位置 offset にある文の [from, to)。末尾の空白は含めない。
export function sentenceAt(text, offset) {
  const segment = segmentAt(sentences, text, offset, () => true);
  if (!segment) return;
  return { from: segment.index, to: segment.index + segment.segment.trimEnd().length };
}

export function wordRangeAt(state, position) {
  const line = state.doc.lineAt(position);
  const word = wordAt(line.text, position - line.from);
  return word && EditorSelection.range(line.from + word.from, line.from + word.to);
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
