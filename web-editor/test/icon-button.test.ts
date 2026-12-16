import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

const src = fileURLToPath(new URL("../src/", import.meta.url));
const read = (path: string) => readFileSync(src + path, "utf8");
const tsx = (dir: string): string[] =>
  readdirSync(src + dir, { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory() ? tsx(`${dir}/${entry.name}`) : entry.name.endsWith(".tsx") ? [`${dir}/${entry.name}`] : []);

/** `<button …>` の開始タグを、属性内の `{…}` を飛ばして拾う。 */
function buttonTags(source: string) {
  const tags: { tag: string; rest: string }[] = [];
  for (const match of source.matchAll(/<button\b/g)) {
    let depth = 0;
    let end = match.index;
    for (; end < source.length; end++) {
      const char = source[end];
      if (char === "{") depth++;
      else if (char === "}") depth--;
      else if (char === ">" && depth === 0) break;
    }
    tags.push({ tag: source.slice(match.index, end + 1), rest: source.slice(end + 1, source.indexOf("</button>", end)) });
  }
  return tags;
}

test("上端・見出し・ステータスのアイコンボタンは .icon-button を使い、アイコンを直下に置く", () => {
  const files = tsx("stanza");
  let count = 0;
  for (const file of files) {
    for (const { tag, rest } of buttonTags(read(file))) {
      if (!/\b(topbar-button|sidebar-toggle)\b/.test(tag)) continue;
      count++;
      assert.match(tag, /\bicon-button\b/, `${file}: topbar-button / sidebar-toggle は .icon-button と併用する`);
      // アイコンは直下の svg か、切り替え用の span(表示中は display: contents)の中だけ。div や button では包まない。
      assert.doesNotMatch(rest, /<(div|button|label)\b/, `${file}: アイコンを余計な要素で包まない`);
    }
  }
  assert.ok(count >= 6, "アイコンボタンを走査できている");
});

test(".icon-button の共通定義が中央寄せと包みの打ち消しを持つ", () => {
  const css = read("ui.css");
  const block = css.slice(css.indexOf(".icon-button {"), css.indexOf("}", css.indexOf(".icon-button {")));
  for (const declaration of ["place-items: center", "align-self: center", "width: var(--control-size-icon)", "height: var(--control-size-icon)", "line-height: 0"]) {
    assert.ok(block.includes(declaration), `.icon-button に ${declaration} がある`);
  }
  assert.match(css, /\.icon-button > svg \{ display: block;/);
  assert.match(css, /\.icon-button > span:not\(\[hidden\]\) \{ display: contents; \}/);
  assert.match(css, /\.editor-group-header > \.icon-button \{ margin-block-start: var\(--divider-width\);/);
});

test("寸法や配置を desktop.css 側で個別に再定義しない", () => {
  const css = read("desktop.css");
  assert.doesNotMatch(css, /^\.sidebar-toggle, \.topbar-button \{/m, "共通定義は ui.css の .icon-button だけに置く");
  assert.doesNotMatch(css, /\.editor-group-header > \.topbar-button \{/);
});
