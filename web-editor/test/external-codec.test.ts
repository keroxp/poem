import assert from "node:assert/strict";
import test from "node:test";
import { createModel, modeTransaction } from "../src/doc-sync.ts";
import { parseExternal, serializeExternal } from "../src/external-codec.ts";
import { NoteFormatError } from "../src/note-format.ts";

test("外部 Poem のヘッダー、空行、装飾、改行コードを保ち、モード変更だけでも保存できる", () => {
  const source = [
    "<!-- poem 1", "id: 255ad9ac-1ceb-43e3-8bd8-10cb5f508299", "mode: outline", "custom: test",
    "-->", "# 題", "## 見出し", "- **強調**", "", "", "本文", "",
  ].join("\r\n");
  const { rows, mode, format } = parseExternal("sample.POEM", source);
  assert.equal(mode, "outline");
  const state = createModel(rows, mode);
  assert.equal(state.doc.toString(), "題\n見出し\n強調\n\n\n本文");
  assert.equal(serializeExternal(state, format), source);
  const prose = modeTransaction(state, "prose").state;
  assert.equal(serializeExternal(prose, format), source.replace("mode: outline", "mode: prose"));
});

test("不正な Poem を Markdown として開かず、未対応の拡張子も拒否する", () => {
  assert.throws(() => parseExternal("bad.poem", "# 題\n本文\n"), NoteFormatError);
  assert.throws(() => parseExternal("mixed.poem", "<!-- poem 1\r\n-->\n# 題\n"), NoteFormatError);
  assert.throws(() => parseExternal("note.txt", "text"));
});

test("タイトルだけの Poem と本文に空行がある Poem を区別する", () => {
  for (const body of ["", "\n", "\n\n"]) {
    const source = "<!-- poem 1\nmode: prose\n-->\n# 題\n" + body;
    const { rows, mode, format } = parseExternal("title.poem", source);
    const state = createModel(rows, mode);
    const edited = state.update({ changes: { from: 0, insert: "新" } }).state;
    assert.equal(serializeExternal(edited, format), source.replace("# 題", "# 新題"));
  }
});
