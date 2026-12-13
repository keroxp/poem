// ペインごとの表示状態の更新。Poetic に依存しない純粋な関数。
// 値の変わらない更新では、同じオブジェクトを返して描き直しを起こさない。

const same = (a: unknown, b: unknown) => a === b;

/** changes の各 id を取り込む。null はそのペインを取り除く。何も変わらなければ panes 自身を返す。 */
export function patchPanes<P extends { id: string }>(
  panes: Record<string, P>, changes: Record<string, Partial<P> | null>, create: (id: string) => P,
): Record<string, P> {
  const next = { ...panes };
  let changed = false;
  for (const [id, change] of Object.entries(changes)) {
    if (change === null) {
      if (id in next) { delete next[id]; changed = true; }
      continue;
    }
    const current = next[id] ?? create(id);
    if (id in next && (Object.keys(change) as (keyof P)[]).every(key => same(change[key], current[key]))) continue;
    next[id] = { ...current, ...change };
    changed = true;
  }
  return changed ? next : panes;
}

/** 行の配列。前回と中身(各行の各値)が同じなら前回の配列を返す。 */
export function reuseRows<R extends object>(previous: readonly R[], next: R[]): readonly R[] {
  if (previous.length !== next.length) return next;
  const equal = next.every((row, index) => {
    const before = previous[index] as Record<string, unknown>;
    return (Object.keys(row) as string[]).every(key => before[key] === (row as Record<string, unknown>)[key]);
  });
  return equal ? previous : next;
}
