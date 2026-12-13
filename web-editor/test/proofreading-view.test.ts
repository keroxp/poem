import assert from "node:assert/strict";
import test from "node:test";
import { ruleListState } from "../src/proofreading-view.ts";

const rules = [{ actual: "子供", replacement: "子ども" }, { actual: "出来る", replacement: "できる" }];

test("lists every rule when the filter is empty", () => {
  const state = ruleListState(rules, " ", 200);
  assert.equal(state.count, "全2件");
  assert.deepEqual(state.rows.map(row => row.key), ["rule:子供", "rule:出来る"]);
  assert.equal(state.rows[0]!.text, "子供 → 子ども");
  assert.equal(state.moreHidden, true);
  assert.equal(state.emptyHidden, true);
  assert.equal(state.clearDisabled, false);
});

test("filters by either side and reports when nothing matches", () => {
  assert.deepEqual(ruleListState(rules, "できる", 200).rows.map(row => row.key), ["rule:出来る"]);
  const none = ruleListState(rules, "なし", 200);
  assert.equal(none.emptyHidden, false);
  assert.equal(none.emptyText, "該当するルールはありません。");
});

test("limits the rows and offers more", () => {
  const state = ruleListState(rules, "", 1);
  assert.equal(state.rows.length, 1);
  assert.equal(state.moreHidden, false);
});

test("keeps the original filter and page size when extending the list", () => {
  const first = ruleListState(rules, " る ", 1);
  assert.equal(first.query, " る ");
  const next = ruleListState(rules, first.query, first.limit + 1);
  assert.equal(next.limit, 2);
  assert.deepEqual(next.rows.map(row => row.key), ["rule:出来る"]);
});

test("distinguishes an empty rule set", () => {
  const state = ruleListState([], "", 200);
  assert.equal(state.emptyText, "ルールがありません。");
  assert.equal(state.clearDisabled, true);
});
