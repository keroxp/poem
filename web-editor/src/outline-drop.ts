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

/** 選んだ見出しのうち、ほかの選んだ見出しの節の中にないもの(節ごと動かす単位)を、本文の順に返す。 */
export function sectionRoots(rows: readonly OutlineRowLike[], sources: number | readonly number[]) {
  const roots: number[] = [];
  let end = -1;
  for (const index of [...new Set(typeof sources === "number" ? [sources] : sources)].sort((a, b) => a - b)) {
    if (!rows[index] || index < end) continue;
    roots.push(index);
    end = sectionEnd(rows, index);
  }
  return roots;
}

/**
 * 見出し(複数なら、選んだ節をまとめて)を gap の前へ落とすときの段階を決める。段階は先頭の見出しのもので、
 * ほかの見出しは同じだけ上下する。直前の見出しの1つ下まで・どの節の最も深い見出しも maxLevel を超えない範囲に収める。
 * 落とせない位置は null。
 */
export function dropPlan(rows: readonly OutlineRowLike[], nestable: boolean, sources: number | readonly number[], gap: number, wanted: number) {
  const roots = sectionRoots(rows, sources);
  if (!roots.length || gap < 0 || gap > rows.length) return null;
  const ranges = roots.map(root => [root, sectionEnd(rows, root)] as const);
  if (ranges.some(([first, end]) => gap > first && gap < end)) return null;
  const inside = (i: number) => ranges.some(([first, end]) => i >= first && i < end);
  // 選んだ節の中と、閉じた見出しの下に隠れた行は、直前の見出しとして数えない。
  let before = gap - 1;
  while (before >= 0 && (inside(before) || rows[before]!.hidden)) before--;
  const rank = rankOf(rows[roots[0]!]!);
  let lowest = 1, highest = maxLevel;
  for (const [first, end] of ranges) {
    const own = rankOf(rows[first]!);
    let deepest = own;
    for (let i = first; i < end; i++) deepest = Math.max(deepest, rankOf(rows[i]!));
    // 動かす幅(段階の差)は、どの見出しも1以上・maxLevel 以下に収まる範囲。
    lowest = Math.max(lowest, rank + 1 - own);
    highest = Math.min(highest, rank + maxLevel - deepest);
  }
  const previous = before >= 0 ? rankOf(rows[before]!) : 0;
  const most = Math.min(previous + 1, highest);
  if (nestable && most < lowest) return null;
  const level = nestable ? Math.min(most, Math.max(lowest, wanted)) : rank;
  let parent = before;
  while (parent >= 0 && rankOf(rows[parent]!) >= level) parent--;
  return { gap, level, parent, roots };
}

/**
 * 見出し(複数なら選んだ節)に、右クリックメニューからできる操作。up・down は同じ階層の隣の節と入れ替える落とし先(gap)、
 * promote・demote は1段上げる・下げられるか。
 */
export function headingMoves(rows: readonly OutlineRowLike[], nestable: boolean, sources: number | readonly number[]) {
  const roots = sectionRoots(rows, sources);
  const none = { up: null, down: null, promote: false, demote: false };
  if (!roots.length) return none;
  const first = roots[0]!, last = roots[roots.length - 1]!;
  const rank = rankOf(rows[first]!);
  const valid = (gap: number, level: number) => dropPlan(rows, nestable, roots, gap, level)?.level === level;
  let before = first - 1;
  while (before >= 0 && rankOf(rows[before]!) > rank) before--;
  const up = before >= 0 && rankOf(rows[before]!) === rank && valid(before, rank) ? before : null;
  const end = sectionEnd(rows, last);
  const down = end < rows.length && rankOf(rows[end]!) === rank && valid(sectionEnd(rows, end), rank) ? sectionEnd(rows, end) : null;
  return { up, down, promote: nestable && rank > 1 && valid(first, rank - 1), demote: nestable && valid(first, rank + 1) };
}
