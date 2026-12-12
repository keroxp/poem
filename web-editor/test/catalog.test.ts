import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { entries } from "../src/catalog/entries.ts";
import { filterEntries } from "../src/catalog/filter.ts";

const all = { search: "", category: "", status: "" };

test("カタログの各見本は一意の ID を持ち、初期状態では全件を表示する", () => {
  const { rows, matched, total } = filterEntries(all);
  assert.equal(new Set(entries.map(entry => entry.id)).size, entries.length);
  assert.equal(total, entries.length);
  assert.equal(matched, total);
  assert.ok(rows.every(row => row.visible));
});

test("検索語の前後の空白と英字の大小を無視し、非表示の見本も同じ順序で残す", () => {
  const { rows, matched } = filterEntries({ ...all, search: "  BUTTON-base  " });
  assert.equal(matched, 1);
  assert.equal(rows.find(row => row.visible)?.entry.id, "button-base");
  rows.forEach((row, index) => assert.equal(row.entry, entries[index]));
});

test("分類・定義の状態・セレクタを組み合わせて絞り込み、該当なしも扱う", () => {
  const filters = { search: ".bar-button", category: "ボタン", status: "共通定義あり" };
  const { rows } = filterEntries(filters);
  assert.ok(rows.find(row => row.entry.id === "button-bar")?.visible);
  assert.ok(rows.filter(row => row.visible).every(({ entry }) =>
    entry.category === filters.category && entry.status === filters.status));
  assert.equal(filterEntries({ ...filters, search: "button-base" }).matched, 0);
  assert.equal(filterEntries({ ...filters, category: "環境依存" }).matched, 0);
});

test("各見本の CSS 参照が本体の定義を指している", () => {
  for (const entry of entries) {
    for (const { file, marker } of entry.sources) {
      const css = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
      assert.ok(css.includes(marker), `${entry.id}: ${file} に ${marker} が見つかりません`);
    }
  }
});
