import assert from "node:assert/strict";
import test from "node:test";
import { highlightCode } from "../src/code-highlight.ts";

test("highlightCode maps highlight.js tokens back to offsets in the source", () => {
  const code = 'const s = "<a & b>"; // note';
  const ranges = highlightCode(code, "javascript");
  const pick = (name: string) => ranges.filter(range => range.className.split(" ").includes(name))
    .map(range => code.slice(range.from, range.to));
  assert.deepEqual(pick("hljs-keyword"), ["const"]);
  assert.deepEqual(pick("hljs-string"), ['"<a & b>"']);
  assert.deepEqual(pick("hljs-comment"), ["// note"]);
});

test("highlightCode returns nothing for no language or an unknown one", () => {
  assert.deepEqual(highlightCode("const x = 1", undefined), []);
  assert.deepEqual(highlightCode("const x = 1", "no-such-language"), []);
});

test("HTML and XML are separate choices highlighted with the same grammar", () => {
  const code = '<div class="a">x</div>';
  assert.deepEqual(highlightCode(code, "html"), highlightCode(code, "xml"));
  assert.ok(highlightCode(code, "html").some(range => range.className.includes("hljs-name")));
});
