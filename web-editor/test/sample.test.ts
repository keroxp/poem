import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { EditorState } from "@codemirror/state";
import { checkable, checkableLine, urlsIn } from "../src/notation-findings.ts";
import type { Row } from "../src/note.ts";
import { createNote, marks } from "../src/note.ts";
import { makeLongSample, sampleNotes, shortSample } from "../src/sample.ts";

test("執筆サンプルはすべての文字装飾を含む", () => {
  const spans = shortSample.flatMap(row => (row.spans ?? []).map(span => ({ ...span, row })));
  for (const span of spans) {
    assert.ok(span.from >= 0 && span.to > span.from, `${span.mark} の対象が本文にありません: ${span.row.text}`);
    if (span.mark === "ruby" || span.mark === "link") assert.equal(typeof span.value, "string", span.mark);
  }
  assert.deepEqual([...new Set(spans.map(span => span.mark))].sort(), [...marks].sort());
});

const notationWords = readFileSync(new URL("../src/initial-notation-rules.tsv", import.meta.url), "utf8")
  .trimEnd().split("\n").map(line => line.split("\t")[0]!);

function notationIn(rows: Row[]) {
  const { doc, extension } = createNote(rows);
  const state = EditorState.create({ doc, extensions: [extension] });
  const flagged: string[] = [], skipped: string[] = [];
  for (let number = 2; number <= doc.lines; number++) {
    const line = doc.line(number);
    const urls = urlsIn(state, line);
    for (const word of notationWords) {
      for (let at = line.text.indexOf(word); at >= 0; at = line.text.indexOf(word, at + 1)) {
        const from = line.from + at;
        (checkableLine(state, line) && checkable(state, urls, from, from + word.length) ? flagged : skipped).push(word);
      }
    }
  }
  return { flagged: flagged.sort(), skipped: skipped.sort() };
}

test("執筆サンプルは校正で指摘される語と、指摘されない語を含む", () => {
  // 行末の語、1行に複数の語、ルビ・コード・リンク・引用の中の語を含める。
  assert.deepEqual(notationIn(shortSample), {
    flagged: ["ウェブサイト", "子供", "子供", "子供"].sort(),
    skipped: ["ウェブサイト", "ウェブサイト", "子供", "子供"].sort(),
  });
});

test("長文サンプルは節ごとに校正で指摘される語を含む", () => {
  const rows = makeLongSample();
  const section = rows.findIndex((row, index) => index > 2 && row.text.startsWith("観察記録"));
  assert.deepEqual(notationIn(rows.slice(0, section)), {
    flagged: ["ウェブサイト", "子供"].sort(),
    skipped: ["子供"],
  });
});

test("長文サンプルは節ごとに言語を替えたコードブロックを含む", () => {
  const blocks = new Map<string, number>();
  let previous: Row | undefined;
  for (const row of makeLongSample()) {
    if (row.style?.kind === "code" && previous?.style?.kind !== "code") {
      const lang = row.style.lang ?? "";
      blocks.set(lang, (blocks.get(lang) ?? 0) + 1);
    }
    previous = row;
  }
  assert.deepEqual([...blocks.keys()].sort(), ["", "javascript", "python", "typescript"]);
  for (const count of blocks.values()) assert.ok(count > 1000, String(count));
});

test("sampleNotes serializes both samples with the long one first", async () => {
  const { decodeNote } = await import("../src/note-file.ts");
  const [long, short] = sampleNotes().map(decodeNote);
  assert.equal(long![0]!.text, "10万行サンプル");
  assert.equal(long!.length, 100_000);
  assert.equal(short![0]!.text, "朝の散歩");
});
