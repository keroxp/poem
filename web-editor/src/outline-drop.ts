// アウトラインの見出し一覧を、落とし先や右クリックメニューの操作として扱う計算(DOM・store に依存しない)。

export interface OutlineRowLike { index: number; level: number | null; hidden?: boolean }

export const rankOf = (row: { level: number | null }) => row.level ?? 1;

/** 見出し index の節(見出しと、その下の深い見出し)の終わりの次の位置。 */
export const sectionEnd = (rows: readonly OutlineRowLike[], index: number) => {
  const rank = rankOf(rows[index]!);
  let end = index + 1;
  while (end < rows.length && rankOf(rows[end]!) > rank) end++;
  return end;
};

const maxLevel = 3;

/**
 * 見出し source の節を gap の前へ落とすときの段階と、落とし先のグループ(見出し)を決める。
 * 段階は、直前の見出しの1つ下まで・節の中でいちばん深い見出しが maxLevel を超えない範囲に収める。落とせない位置は null。
 */
export function dropPlan(rows: readonly OutlineRowLike[], nestable: boolean, source: number, gap: number, wanted: number) {
  if (!rows[source] || gap < 0 || gap > rows.length) return null;
  const end = sectionEnd(rows, source);
  if (gap > source && gap < end) return null;
  let before = gap - 1;
  // 自分の節の中と、閉じた見出しの下に隠れた行は、直前の見出しとして数えない。
  while (before >= 0 && ((before >= source && before < end) || rows[before]!.hidden)) before = before >= source && before < end ? source - 1 : before - 1;
  const rank = rankOf(rows[source]!);
  let deepest = rank;
  for (let i = source; i < end; i++) deepest = Math.max(deepest, rankOf(rows[i]!));
  const previous = before >= 0 ? rankOf(rows[before]!) : 0;
  const most = nestable ? Math.max(1, Math.min(previous + 1, maxLevel - (deepest - rank))) : rank;
  const level = nestable ? Math.min(most, Math.max(1, wanted)) : rank;
  let parent = before;
  while (parent >= 0 && rankOf(rows[parent]!) >= level) parent--;
  return { gap, level, parent, end };
}

/**
 * 見出し index に、右クリックメニューからできる操作。up・down は同じ階層の隣の節と入れ替える落とし先(gap)、
 * promote・demote は見出しを1段上げる・下げられるか。
 */
export function headingMoves(rows: readonly OutlineRowLike[], nestable: boolean, index: number) {
  const row = rows[index];
  if (!row) return { up: null, down: null, promote: false, demote: false };
  const rank = rankOf(row);
  const valid = (gap: number, level: number) => dropPlan(rows, nestable, index, gap, level)?.level === level;
  let before = index - 1;
  while (before >= 0 && rankOf(rows[before]!) > rank) before--;
  const up = before >= 0 && rankOf(rows[before]!) === rank && valid(before, rank) ? before : null;
  const end = sectionEnd(rows, index);
  const down = end < rows.length && rankOf(rows[end]!) === rank && valid(sectionEnd(rows, end), rank) ? sectionEnd(rows, end) : null;
  return { up, down, promote: nestable && rank > 1 && valid(index, rank - 1), demote: nestable && valid(index, rank + 1) };
}
