// 校正ルールの読み込み・編集・照合に使う純粋な処理。DOMや保存先に依存しないのでテストから直接使える。
import type { Rule } from "./notation-findings.ts";

/** 標準ルールのうち無効にしたものと、利用者が足したルール。 */
export interface RuleBook { disabled: string[]; custom: Rule[] }
export interface ParsedRules { rules: Rule[]; problems: string[] }

export const maxRuleLength = 64;
export const maxCustomRules = 5000;
export const emptyRuleBook: RuleBook = { disabled: [], custom: [] };

/** 検出する表記と置換後の表記が使えるかを確かめ、使えなければ理由を返す。 */
export function ruleProblem(actual: string, replacement: string): string | null {
  if (!actual) return "検出する表記が空です";
  if (!replacement) return "置換後の表記が空です";
  if (replacement.includes(actual)) return "置換後に検出する表記が含まれています（修正しても指摘が消えません）";
  if ((actual + replacement).includes("\uFFFD")) return "文字化けしています（UTF-8で保存し直してください）";
  if (actual.length > maxRuleLength || replacement.length > maxRuleLength) return `${maxRuleLength}文字までです`;
  if (/[\r\n]/.test(actual + replacement)) return "改行は使えません";
  return null;
}

function splitCsv(line: string): string[] {
  const fields: string[] = [];
  let field = "", quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i]!;
    if (quoted) {
      if (char !== '"') field += char;
      else if (line[i + 1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (char === '"' && !field.trim()) { quoted = true; field = ""; }
    else if (char === ",") { fields.push(field); field = ""; }
    else field += char;
  }
  fields.push(field);
  return fields;
}

function collect(pairs: [number | string, unknown, unknown][]): ParsedRules {
  const byActual = new Map<string, Rule>();
  const problems: string[] = [];
  for (const [where, a, r] of pairs) {
    if (typeof a !== "string" || typeof r !== "string") { problems.push(`${where}: 文字列ではありません`); continue; }
    const actual = a.trim(), replacement = r.trim();
    const problem = ruleProblem(actual, replacement);
    if (problem) { problems.push(`${where}: ${problem}`); continue; }
    byActual.delete(actual); // 同じ表記が重なったら後のものを使う
    byActual.set(actual, { actual, replacement });
  }
  return { rules: [...byActual.values()], problems };
}

/**
 * ルールの一覧を読み取る。タブ区切り・カンマ区切り（1行1ルール、「検出する表記, 置換後」の順）と、
 * JSON（`[{"actual","replacement"}]` または `[["検出","置換"]]`）に対応する。
 * 空行と `#` で始まる行は無視する。
 */
export function parseRules(text: string): ParsedRules {
  const source = text.replace(/^﻿/, "");
  if (/^\s*[[{]/.test(source)) {
    let data: unknown, isJson = true;
    try {
      data = JSON.parse(source);
    } catch {
      isJson = false;
    }
    if (isJson) {
      const list = Array.isArray(data) ? data : (data as { rules?: unknown } | null)?.rules;
      if (!Array.isArray(list)) return { rules: [], problems: ["ルールの配列が見つかりません"] };
      return collect(list.map((item, index) => {
        const entry = Array.isArray(item) ? { actual: item[0], replacement: item[1] } : item ?? {};
        return [`${index + 1}件目`, entry.actual, entry.replacement];
      }));
    }
    // JSONでなければ、「[注]」のように記号で始まる行を含む表として読む。
    const lines = parseLines(source);
    return lines.rules.length ? lines : { rules: [], problems: ["JSONとして読み取れません"] };
  }
  return parseLines(source);
}

function parseLines(source: string): ParsedRules {
  const pairs: [string, unknown, unknown][] = [];
  const problems: string[] = [];
  source.split(/\r\n|\r|\n/).forEach((line, index) => {
    if (!line.trim() || line.startsWith("#")) return;
    const fields = line.includes("\t") ? line.split("\t") : splitCsv(line);
    if (fields.length < 2) { problems.push(`${index + 1}行目: 区切り（タブまたはカンマ）がありません`); return; }
    pairs.push([`${index + 1}行目`, fields[0], fields[1]]);
  });
  const collected = collect(pairs);
  return { rules: collected.rules, problems: [...problems, ...collected.problems] };
}

/** 保存された値を RuleBook に直す。壊れた項目は捨てる。 */
export function readRuleBook(value: unknown): RuleBook {
  const saved = (value && typeof value === "object" ? value : {}) as { disabled?: unknown; custom?: unknown };
  const disabled = Array.isArray(saved.disabled)
    ? [...new Set(saved.disabled.filter((actual): actual is string => typeof actual === "string"))] : [];
  const custom = Array.isArray(saved.custom)
    ? collect(saved.custom.slice(0, maxCustomRules).map((rule, index) =>
      [index, (rule as Rule | null)?.actual, (rule as Rule | null)?.replacement])).rules : [];
  return { disabled, custom };
}

/** 利用者のルールは標準ルールを同じ表記で上書きする。 */
export function activeRules(builtin: Rule[], book: RuleBook): Rule[] {
  const custom = new Set(book.custom.map(rule => rule.actual));
  const disabled = new Set(book.disabled);
  return [...book.custom, ...builtin.filter(rule => !custom.has(rule.actual) && !disabled.has(rule.actual))];
}

export function addRules(book: RuleBook, rules: Rule[]): { book: RuleBook; added: number; updated: number; overflow: number } {
  const custom = new Map(book.custom.map(rule => [rule.actual, rule]));
  let added = 0, updated = 0, overflow = 0;
  for (const rule of rules) {
    if (custom.has(rule.actual)) {
      if (custom.get(rule.actual)!.replacement !== rule.replacement) updated++;
    } else if (custom.size >= maxCustomRules) {
      overflow++;
      continue;
    } else added++;
    custom.set(rule.actual, rule);
  }
  return { book: { ...book, custom: [...custom.values()] }, added, updated, overflow };
}

export function removeCustomRule(book: RuleBook, actual: string): RuleBook {
  return { ...book, custom: book.custom.filter(rule => rule.actual !== actual) };
}

export function setBuiltinEnabled(book: RuleBook, actual: string, enabled: boolean): RuleBook {
  const rest = book.disabled.filter(name => name !== actual);
  return { ...book, disabled: enabled ? rest : [...rest, actual] };
}

/** 本文から違反を探す正規表現。長い表記を先に試す。ルールがなければ null。 */
export function ruleMatcher(rules: Rule[]): { pattern: RegExp; rules: Map<string, Rule> } | null {
  if (!rules.length) return null;
  const byActual = new Map(rules.map(rule => [rule.actual, rule]));
  const words = [...byActual.keys()].sort((a, b) => b.length - a.length);
  return { pattern: new RegExp(words.map(RegExp.escape).join("|"), "gu"), rules: byActual };
}
