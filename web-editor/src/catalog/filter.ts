import { entries, type Entry } from "./entries.ts";

export interface Filters {
  search: string;
  category: string;
  status: string;
}

export function filterEntries({ search, category, status }: Filters) {
  const query = search.trim().toLocaleLowerCase();
  // 非表示の行も残し、絞り込みで iframe の入力値や開閉状態を失わないようにする。
  const rows = entries.map((entry: Entry) => ({
    entry,
    visible: (!category || entry.category === category)
      && (!status || entry.status === status)
      && (!query || [entry.name, entry.id, entry.selector, entry.uses, entry.note]
        .join(" ").toLocaleLowerCase().includes(query)),
  }));
  return { rows, matched: rows.filter(row => row.visible).length, total: rows.length };
}
