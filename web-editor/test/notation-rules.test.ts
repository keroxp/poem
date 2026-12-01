import assert from "node:assert/strict";
import test from "node:test";
import { activeRules, addRules, emptyRuleBook, parseRules, readRuleBook, removeCustomRule, ruleMatcher, setBuiltinEnabled } from "../src/notation-rules.ts";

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

test("custom rules override and disabled builtin rules drop out", () => {
  const builtin = [{ actual: "子供", replacement: "子ども" }, { actual: "出来る", replacement: "できる" }];
  let book = setBuiltinEnabled(emptyRuleBook, "出来る", false);
  assert.deepEqual(activeRules(builtin, book).map(rule => rule.actual), ["子供"]);
  book = addRules(book, [{ actual: "子供", replacement: "こども" }]).book;
  assert.deepEqual(activeRules(builtin, book), [{ actual: "子供", replacement: "こども" }]);
  assert.deepEqual(activeRules(builtin, removeCustomRule(book, "子供")).map(rule => rule.replacement), ["子ども"]);
  book = setBuiltinEnabled(book, "出来る", true);
  assert.deepEqual(book.disabled, []);
});

test("addRules counts added and updated rules", () => {
  const first = addRules(emptyRuleBook, [{ actual: "A", replacement: "B" }]);
  const second = addRules(first.book, [{ actual: "A", replacement: "C" }, { actual: "D", replacement: "E" }]);
  assert.deepEqual([first.added, second.added, second.updated], [1, 1, 1]);
});

test("readRuleBook discards broken entries", () => {
  assert.deepEqual(readRuleBook({ disabled: ["a", 1], custom: [{ actual: "x", replacement: "y" }, null, { actual: "z" }] }),
    { disabled: ["a"], custom: [{ actual: "x", replacement: "y" }] });
  assert.deepEqual(readRuleBook("junk"), emptyRuleBook);
});

test("matcher prefers longer words and is null without rules", () => {
  assert.equal(ruleMatcher([]), null);
  const matcher = ruleMatcher([{ actual: "ウェブ", replacement: "Web" }, { actual: "ウェブサイト", replacement: "Webサイト" }])!;
  assert.equal("ウェブサイト".match(matcher.pattern)![0], "ウェブサイト");
});
