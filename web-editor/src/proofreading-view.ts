interface Rule { actual: string; replacement: string }

export const ruleListLimit = 200;
export const ruleKeyPrefix = "rule:";

/** ルール・絞り込み語・表示上限から、校正タブの一覧と件数の表示状態を作る。 */
export function ruleListState(rules: readonly Rule[], query: string, limit: number) {
  const word = query.trim();
  const matched = word ? rules.filter(rule => rule.actual.includes(word) || rule.replacement.includes(word)) : rules;
  return {
    query, limit,
    count: `全${rules.length.toLocaleString("ja")}件`,
    rows: matched.slice(0, limit).map(rule => ({
      key: ruleKeyPrefix + rule.actual,
      text: `${rule.actual} → ${rule.replacement}`,
      label: `「${rule.actual}」のルールを削除`,
    })),
    moreHidden: matched.length <= limit,
    emptyText: rules.length ? "該当するルールはありません。" : "ルールがありません。",
    emptyHidden: matched.length > 0,
    clearDisabled: !rules.length,
  };
}
