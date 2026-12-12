import type { EditorState } from "@codemirror/state";
import { SearchQuery, getSearchQuery } from "@codemirror/search";

const countLimit = 10000;
// 一致数と、選択中の一致が何番目かを数える。大きな文書では countLimit で打ち切る。
export function countMatches(state: EditorState) {
  const query = getSearchQuery(state);
  if (!query.search || !query.valid) return { total: 0, index: 0, capped: false };
  const { from, to } = state.selection.main;
  let total = 0, index = 0;
  const cursor = query.getCursor(state);
  for (let next = cursor.next(); !next.done; next = cursor.next()) {
    total++;
    if (next.value.from === from && next.value.to === to) index = total;
    if (total >= countLimit) return { total, index, capped: true };
  }
  return { total, index, capped: false };
}

export function describe({ total, index, capped }: { total: number; index: number; capped: boolean }, query: SearchQuery) {
  if (!query.search) return "";
  if (!query.valid) return "正規表現が正しくありません";
  if (!total) return "見つかりません";
  const count = capped ? `${total}+` : String(total);
  return index ? `${index} / ${count}` : `${count}件`;
}
