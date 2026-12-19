// 校正ルールの保存先。利用者のルールの一覧を保存し、変更を通知する。
import type { Rule } from "./notation-findings.ts";
import { migrateLegacyRules, readRules } from "./notation-rules.ts";
import initialSource from "./initial-notation-rules.tsv?raw";

const storageKey = "poem-notation-rules-v2";
const legacyStorageKey = "poem-notation-rules-v1"; // 標準ルールと追加ルールを分けていた形式

const initialRules: Rule[] = initialSource.trimEnd().split("\n").map(line => {
  const [actual, replacement] = line.split("\t") as [string, string];
  return { actual, replacement };
});

function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

function load(): Rule[] {
  const saved = read(storageKey);
  if (Array.isArray(saved)) return readRules(saved);
  return migrateLegacyRules(read(legacyStorageKey), initialRules);
}

let rules = load();
const listeners = new Set<() => void>();
const userListeners = new Set<() => void>();

export const notationRules = {
  /** いま有効なルール。変更のたびに新しい配列になる。 */
  get rules() { return rules; },
  /** 反映して保存する。保存できなくてもこの起動中は反映し、保存できたかを返す。 */
  set(next: Rule[]): boolean {
    let saved = true;
    rules = next;
    try {
      localStorage.setItem(storageKey, JSON.stringify(rules));
    } catch {
      saved = false;
    }
    for (const listener of listeners) listener();
    for (const listener of userListeners) listener();
    return saved;
  },
  /** 外部ファイルからの変更を反映する。 */
  replaceExternal(next: Rule[]) {
    rules = next;
    try {
      localStorage.setItem(storageKey, JSON.stringify(rules));
    } catch { /* この起動中は反映する。 */ }
    for (const listener of listeners) listener();
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  onUserChange(listener: () => void) {
    userListeners.add(listener);
    return () => { userListeners.delete(listener); };
  },
};
