// コードブロックの構文ハイライト。highlight.js のコアに、よく使う言語だけを登録する。
import hljs from "highlight.js/lib/core";
import bash from "highlight.js/lib/languages/bash";
import c from "highlight.js/lib/languages/c";
import cpp from "highlight.js/lib/languages/cpp";
import csharp from "highlight.js/lib/languages/csharp";
import css from "highlight.js/lib/languages/css";
import diff from "highlight.js/lib/languages/diff";
import go from "highlight.js/lib/languages/go";
import java from "highlight.js/lib/languages/java";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import kotlin from "highlight.js/lib/languages/kotlin";
import markdown from "highlight.js/lib/languages/markdown";
import php from "highlight.js/lib/languages/php";
import python from "highlight.js/lib/languages/python";
import ruby from "highlight.js/lib/languages/ruby";
import rust from "highlight.js/lib/languages/rust";
import scss from "highlight.js/lib/languages/scss";
import sql from "highlight.js/lib/languages/sql";
import swift from "highlight.js/lib/languages/swift";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";

// セレクトに出す順番。id は保存形式(```の後)に書く名前で、highlight.js の言語名でもある。
// HTML と XML は別の言語として選べるが、ハイライトには同じ文法(xml)を使う。
export const codeLanguages = [
  { id: "bash", label: "Bash", lang: bash },
  { id: "c", label: "C", lang: c },
  { id: "cpp", label: "C++", lang: cpp },
  { id: "csharp", label: "C#", lang: csharp },
  { id: "css", label: "CSS", lang: css },
  { id: "diff", label: "Diff", lang: diff },
  { id: "go", label: "Go", lang: go },
  { id: "html", label: "HTML", lang: xml },
  { id: "java", label: "Java", lang: java },
  { id: "javascript", label: "JavaScript", lang: javascript },
  { id: "json", label: "JSON", lang: json },
  { id: "kotlin", label: "Kotlin", lang: kotlin },
  { id: "markdown", label: "Markdown", lang: markdown },
  { id: "php", label: "PHP", lang: php },
  { id: "python", label: "Python", lang: python },
  { id: "ruby", label: "Ruby", lang: ruby },
  { id: "rust", label: "Rust", lang: rust },
  { id: "scss", label: "SCSS", lang: scss },
  { id: "sql", label: "SQL", lang: sql },
  { id: "swift", label: "Swift", lang: swift },
  { id: "typescript", label: "TypeScript", lang: typescript },
  { id: "xml", label: "XML", lang: xml },
  { id: "yaml", label: "YAML", lang: yaml },
] as const;

for (const { id, lang } of codeLanguages) hljs.registerLanguage(id, lang);

export interface HighlightRange { from: number; to: number; className: string }

const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", "#x27": "'", "#39": "'" };

// highlight.js の HTML(span と文字参照だけ)を、元の文字列の位置とクラス名の範囲にする。
function rangesFromHtml(html: string) {
  const ranges: HighlightRange[] = [];
  const open: { from: number; className: string }[] = [];
  let at = 0;
  for (const [token, className, closing, entity] of html.matchAll(/<span class="([^"]*)">|(<\/span>)|&(#?\w+);|[^<&]+/g)) {
    if (className !== undefined) open.push({ from: at, className });
    else if (closing) {
      const start = open.pop();
      if (start && start.from < at) ranges.push({ from: start.from, to: at, className: start.className });
    } else if (entity !== undefined) at += (entities[entity] ?? token).length;
    else at += token.length;
  }
  return ranges;
}

const cache = new Map<string, HighlightRange[]>();

// 登録していない言語や、ハイライトに失敗したときは空の配列を返す。
export function highlightCode(code: string, language: string | undefined): HighlightRange[] {
  if (!language || !code || !hljs.getLanguage(language)) return [];
  const key = language + "\0" + code;
  const cached = cache.get(key);
  if (cached) {
    cache.delete(key);
    cache.set(key, cached);
    return cached;
  }
  let ranges: HighlightRange[];
  try {
    ranges = rangesFromHtml(hljs.highlight(code, { language, ignoreIllegals: true }).value);
  } catch {
    ranges = [];
  }
  cache.set(key, ranges);
  if (cache.size > 200) cache.delete(cache.keys().next().value!);
  return ranges;
}
