import type { EditorState, Text } from "@codemirror/state";
import { SearchQuery, getSearchQuery } from "@codemirror/search";

const countLimit = 10000;

interface Matches { query: SearchQuery; froms: number[]; tos: number[]; capped: boolean }
// 一致した位置は文書と検索語ごとに覚える。選択が動くだけなら、数え直さず二分探索で何番目かを求める。
const cache = new WeakMap<Text, Matches>();

function findMatches(state: EditorState, query: SearchQuery): Matches {
  const cached = cache.get(state.doc);
  if (cached && cached.query.eq(query)) return cached;
  const matches: Matches = { query, froms: [], tos: [], capped: false };
  const cursor = query.getCursor(state);
  for (let next = cursor.next(); !next.done; next = cursor.next()) {
    matches.froms.push(next.value.from);
    matches.tos.push(next.value.to);
    if (matches.froms.length >= countLimit) {
      matches.capped = true;
      break;
    }
  }
  cache.set(state.doc, matches);
  return matches;
}

// 一致数と、選択中の一致が何番目かを数える。大きな文書では countLimit で打ち切る。
export function countMatches(state: EditorState) {
  const query = getSearchQuery(state);
  if (!query.search || !query.valid) return { total: 0, index: 0, capped: false };
  const { from, to } = state.selection.main;
  const { froms, tos, capped } = findMatches(state, query);
  let low = 0, high = froms.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (froms[mid]! < from) low = mid + 1;
    else high = mid;
  }
  const index = low < froms.length && froms[low] === from && tos[low] === to ? low + 1 : 0;
  return { total: froms.length, index, capped };
}

export function describe({ total, index, capped }: { total: number; index: number; capped: boolean }, query: SearchQuery) {
  if (!query.search) return "";
  if (!query.valid) return "正規表現が正しくありません";
  if (!total) return "見つかりません";
  const count = capped ? `${total}+` : String(total);
  return index ? `${index} / ${count}` : `${count}件`;
}
