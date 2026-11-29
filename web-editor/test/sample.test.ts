import assert from "node:assert/strict";
import test from "node:test";
import { marks } from "../src/note.ts";
import { shortSample } from "../src/sample.ts";

test("執筆サンプルはすべての文字装飾を含む", () => {
  const spans = shortSample.flatMap(row => (row.spans ?? []).map(span => ({ ...span, row })));
  for (const span of spans) {
    assert.ok(span.from >= 0 && span.to > span.from, `${span.mark} の対象が本文にありません: ${span.row.text}`);
    if (span.mark === "ruby" || span.mark === "link") assert.equal(typeof span.value, "string", span.mark);
  }
  assert.deepEqual([...new Set(spans.map(span => span.mark))].sort(), [...marks].sort());
});
