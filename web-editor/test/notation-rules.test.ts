import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { addRules, maxRules, migrateLegacyRules, parseRules, readRules, removeRule, ruleMatcher } from "../src/notation-rules.ts";

test("parses tab, comma and quoted rules, skipping comments and reporting problems", () => {
  const { rules, problems } = parseRules("﻿# 注釈\n子供\t子ども\n\n\"a,b\",\"c\"\"d\"\n区切りなし\n同じ\t同じ\n子供\t子等\n");
  assert.deepEqual(rules, [{ actual: "a,b", replacement: 'c"d' }, { actual: "子供", replacement: "子等" }]);
  assert.equal(problems.length, 2);
  assert.match(problems[0]!, /^5行目/);
});

test("rejects rules whose replacement still matches, and mojibake", () => {
  assert.deepEqual(parseRules("Web\tWebサイト\n\uFFFD\tx").rules, []);
  assert.equal(parseRules("Web\tWebサイト").problems.length, 1);
});

test("falls back to table parsing when a line starts with a bracket; tolerates spaces after commas", () => {
  assert.deepEqual(parseRules("[注]\t［注］").rules, [{ actual: "[注]", replacement: "［注］" }]);
  assert.deepEqual(parseRules('"a", "b"').rules, [{ actual: "a", replacement: "b" }]);
});

test("parses JSON objects and pairs", () => {
  const { rules, problems } = parseRules('[{"actual":"A","replacement":"B"},["C","D"],{"actual":1}]');
  assert.deepEqual(rules, [{ actual: "A", replacement: "B" }, { actual: "C", replacement: "D" }]);
  assert.equal(problems.length, 1);
  assert.deepEqual(parseRules("[oops").rules, []);
});

test("addRules counts added and updated rules and keeps the position of updated ones", () => {
  const first = addRules([], [{ actual: "A", replacement: "B" }]);
  const second = addRules(first.rules, [{ actual: "A", replacement: "C" }, { actual: "D", replacement: "E" }]);
  assert.deepEqual([first.added, second.added, second.updated], [1, 1, 1]);
  assert.deepEqual(second.rules, [{ actual: "A", replacement: "C" }, { actual: "D", replacement: "E" }]);
  assert.deepEqual(removeRule(second.rules, "A"), [{ actual: "D", replacement: "E" }]);
});

test("readRules discards broken entries", () => {
  assert.deepEqual(readRules([{ actual: "x", replacement: "y" }, null, { actual: "z" }]), [{ actual: "x", replacement: "y" }]);
  assert.deepEqual(readRules("junk"), []);
});

test("matcher prefers longer words and is null without rules", () => {
  assert.equal(ruleMatcher([]), null);
  const matcher = ruleMatcher([{ actual: "ウェブ", replacement: "Web" }, { actual: "ウェブサイト", replacement: "Webサイト" }])!;
  assert.equal("ウェブサイト".match(matcher.pattern)![0], "ウェブサイト");
});

const initial = [{ actual: "子供", replacement: "子ども" }, { actual: "ウェブサイト", replacement: "Webサイト" }];

test("migrateLegacyRules keeps custom rules first, drops disabled and overridden initial rules", () => {
  assert.deepEqual(migrateLegacyRules(null, initial), initial);
  assert.deepEqual(migrateLegacyRules("junk", initial), initial);
  assert.deepEqual(migrateLegacyRules({}, initial), initial);
  assert.deepEqual(migrateLegacyRules({ disabled: ["子供"], custom: [] }, initial), [initial[1]]);
  assert.deepEqual(migrateLegacyRules({ disabled: [], custom: [{ actual: "子供", replacement: "こども" }] }, initial),
    [{ actual: "子供", replacement: "こども" }, initial[1]]);
});

test("migrateLegacyRules never exceeds the rule limit", () => {
  const custom = Array.from({ length: maxRules }, (_, index) => ({ actual: `a${index}`, replacement: "b" }));
  assert.equal(migrateLegacyRules({ custom }, initial).length, maxRules);
});

test("initial rules are all valid", () => {
  const lines = readFileSync(new URL("../src/initial-notation-rules.tsv", import.meta.url), "utf8").trimEnd().split("\n");
  const { rules, problems } = parseRules(lines.join("\n"));
  assert.deepEqual(problems, []);
  assert.equal(rules.length, lines.length);
});
