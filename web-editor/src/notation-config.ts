// 校正ルールの保存先。標準ルールと利用者の設定を合わせた、いま有効なルールを配る。
import type { Rule } from "./notation-findings.ts";
import type { RuleBook } from "./notation-rules.ts";
import { activeRules, readRuleBook } from "./notation-rules.ts";
import builtinSource from "./notation-rules.tsv?raw";

const storageKey = "poem-notation-rules-v1";

export const builtinRules: Rule[] = builtinSource.trimEnd().split("\n").map(line => {
  const [actual, replacement] = line.split("\t") as [string, string];
  return { actual, replacement };
});

function load(): RuleBook {
  try {
    return readRuleBook(JSON.parse(localStorage.getItem(storageKey) ?? "null"));
  } catch {
    return readRuleBook(null);
  }
}

let book = load();
let rules = activeRules(builtinRules, book);
const listeners = new Set<() => void>();

export const notationRules = {
  get book() { return book; },
  /** いま有効なルール。変更のたびに新しい配列になる。 */
  get rules() { return rules; },
  /** 反映して保存する。保存できなくてもこの起動中は反映し、保存できたかを返す。 */
  set(next: RuleBook): boolean {
    let saved = true;
    book = next;
    rules = activeRules(builtinRules, book);
    try {
      localStorage.setItem(storageKey, JSON.stringify(book));
    } catch {
      saved = false;
    }
    for (const listener of listeners) listener();
    return saved;
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
};
