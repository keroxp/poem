import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { EditorState } from "@codemirror/state";
import storage from "../../desktop/notes.cjs";
import type { Row } from "../src/note.ts";
import type { NoteMode } from "../src/note.ts";
import { createNote, noteMode, readRows } from "../src/note.ts";
import { blankNote, bodyPreview, decodeNote, decodeNoteFile, encodeNote, encodeNoteAsync, noteIsEmpty, textNoteIsEmpty, textPreview } from "../src/note-file.ts";
import { makeLongSample } from "../src/sample.ts";

const makeState = (rows: Row[], mode: NoteMode = "outline") => {
  const { doc, extension } = createNote(rows);
  return EditorState.create({ doc, extensions: [extension, noteMode.init(() => mode)] });
};
const encode = (rows: Row[]) => encodeNote(makeState(rows));
const tempProfile = async (t: { after(fn: () => unknown): void }) => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), "poem-file-test-"));
  t.after(() => fs.rm(profile, { recursive: true, force: true }));
  return profile;
};
const names = async (directory: string) => (await fs.readdir(directory)).filter(name => !name.startsWith(".")).sort();

test("the editor state survives a round trip through the file format", () => {
  const rows: Row[] = [
    { text: "メモ" },
    { text: "漢字と強調と下線", spans: [
      { mark: "ruby", from: 0, to: 2, value: "かんじ" },
      { mark: "emphasis", from: 3, to: 5, value: true },
      { mark: "underline", from: 6, to: 8, value: true },
    ] },
    { text: "引用", style: { kind: "quote", depth: 0 } },
    { text: "📚続き", style: { kind: "text", depth: 2, number: 4 }, spans: [
      { mark: "bold", from: 0, to: 2, value: true },
      { mark: "link", from: 0, to: 4, value: "https://example.org/" },
    ] },
    { text: "const x = 1", style: { kind: "code", depth: 0 } },
    { text: "" },
  ];
  const text = encode(rows);
  const decoded = decodeNote(text);
  assert.deepEqual(readRows(makeState(decoded), 1, decoded.length + 1), readRows(makeState(rows), 1, rows.length + 1));
  assert.equal(encodeNote(makeState(decoded)), text);
  assert.deepEqual(decodeNote(encode([{ text: "題だけ" }])), [{ text: "題だけ" }, { text: "" }]);
});

test("previews and emptiness are read from saved text", () => {
  assert.equal(bodyPreview(makeState([{ text: "" }, { text: "" }, { text: "  最初の行  " }, { text: "次" }]).doc), "最初の行");
  assert.equal(textPreview(encode([{ text: "" }, { text: "" }, { text: "  **書き出し**  ", spans: [] }])), "**書き出し**");
  assert.equal(textPreview("壊れたファイル"), "");
  assert.equal(noteIsEmpty(makeState([{ text: " " }, { text: "" }, { text: "  " }]).doc), true);
  // タイトルだけ書いたメモは空とみなさない(タブを閉じてもゴミ箱へ移さない)。
  assert.equal(noteIsEmpty(makeState([{ text: "題" }, { text: "" }]).doc), false);
  assert.equal(textNoteIsEmpty(encode([{ text: "" }, { text: " " }, { text: "", style: { kind: "text", depth: 1 } }])), true);
  assert.equal(textNoteIsEmpty(encode([{ text: "題" }, { text: " " }])), false);
  assert.equal(textNoteIsEmpty(encode([{ text: "" }, { text: "子", style: { kind: "text", depth: 1 } }])), false);
  assert.equal(textNoteIsEmpty("壊れたファイル"), false);
  // 新規メモが最初に持つ仮のタイトルは、書き換えていなければ空とみなす。
  assert.equal(noteIsEmpty(makeState([{ text: "無題のメモ" }, { text: "" }]).doc), true);
  assert.equal(noteIsEmpty(makeState([{ text: "無題のメモ" }, { text: "本文" }]).doc), false);
  assert.equal(textNoteIsEmpty(encode([{ text: "無題のメモ" }, { text: "" }])), true);
  assert.equal(textNoteIsEmpty(encode([{ text: "無題のメモ" }, { text: "本文" }])), false);
});

test("file names follow the title, avoid collisions, and never overwrite", async t => {
  const notes = new storage.Notes(await tempProfile(t), (file: string) => fs.rm(file, { recursive: true }));
  const first = (await notes.list([encode([{ text: "最初のメモ" }, { text: "本文" }])])).notes[0];
  assert.deepEqual(await names(notes.library), ["最初のメモ.poem"]);

  const created = await notes.create();
  assert.equal(created.title, "無題のメモ");
  assert.deepEqual(await names(notes.library), ["最初のメモ.poem", "無題のメモ.poem"]);
  // 保存処理が作る新規メモは、閉じたときに空のメモとして片付けられる。
  assert.equal(textNoteIsEmpty(created.text), true);
  await notes.save(created.id, encode([{ text: "最初のメモ" }, { text: "二つ目" }]));
  assert.deepEqual(await names(notes.library), ["最初のメモ 2.poem", "最初のメモ.poem"]);
  // 番号付きの名前は、タイトルが変わらない限りそのまま。
  await notes.save(created.id, encode([{ text: "最初のメモ" }, { text: "編集" }]));
  assert.deepEqual(await names(notes.library), ["最初のメモ 2.poem", "最初のメモ.poem"]);
  await notes.save(created.id, encode([{ text: "a/b: c?" }, { text: "記号" }]));
  assert.deepEqual(await names(notes.library), ["a／b： c？.poem", "最初のメモ.poem"]);

  const saved = await fs.readFile(path.join(notes.library, "a／b： c？.poem"), "utf8");
  assert.equal(saved, `<!-- poem 1\nid: ${created.id}\nmode: outline\n-->\n# a/b: c?\n記号\n`);
  const restarted = new storage.Notes(notes.profile, (file: string) => fs.rm(file, { recursive: true }));
  const listed = await restarted.list();
  // 最初のメモは一度も保存していないので、ファイルに ID がなく、読み込みのたびに新しい ID になる。
  assert.equal(listed.notes.length, 2);
  assert.ok(listed.notes.some((item: { id: string }) => item.id === created.id));
  assert.notEqual(first.id, undefined);
  assert.equal((await restarted.open(created.id)).title, "a/b: c?");
});

test("the title-to-file-name rules", () => {
  const { fileBase } = storage;
  assert.equal(fileBase("  題  "), "題");
  assert.equal(fileBase(".hidden."), "．hidden．");
  assert.equal(fileBase("a\u0001b"), "ab");
  assert.equal(fileBase(""), "無題");
  assert.equal(fileBase("CON"), "CON_");
  assert.equal(fileBase("com1.txt"), "com1_.txt");
  assert.equal(fileBase("console"), "console");
  assert.equal(fileBase("が".normalize("NFD")), "が");
  const long = fileBase("👨‍👩‍👧".repeat(30));
  assert.ok(Buffer.byteLength(long) <= 200);
  assert.equal(long.length % "👨‍👩‍👧".length, 0, "書記素の途中で切らない");
});

test("headers keep the ID and unknown keys, and CRLF files stay CRLF", async t => {
  const notes = new storage.Notes(await tempProfile(t), (file: string) => fs.rm(file, { recursive: true }));
  await notes.list([encode([{ text: "最初" }])]);
  const id = "dd8882b1-59f8-4c06-ae94-22912071c03e";
  const file = path.join(notes.library, "手で置いた.poem");
  await fs.writeFile(file, `<!-- poem 1\r\nfuture: 残す\r\nid: ${id}\r\n-->\r\n# 手で置いた\r\n本文\r\n`);
  await fs.writeFile(path.join(notes.library, "IDなし.poem"), "<!-- poem 1\n-->\n# IDなし\n\n");
  await fs.writeFile(path.join(notes.library, "複製.poem"), `<!-- poem 1\nid: ${id}\n-->\n# 複製\n\n`);
  await fs.writeFile(path.join(notes.library, "旧形式.poem"), "{\"version\":1}");
  const listed = await notes.list();
  assert.equal(listed.skipped, 1);
  const ids = listed.notes.map((item: { id: string }) => item.id);
  assert.equal(new Set(ids).size, 4, "重なった ID には新しい ID を割り当てる(名前順で先のファイルが ID を持つ)");
  assert.ok(ids.includes(id));
  await notes.save(id, encode([{ text: "手で置いた" }, { text: "保存" }]));
  assert.equal(await fs.readFile(file, "utf8"), `<!-- poem 1\r\nid: ${id}\r\nmode: outline\r\nfuture: 残す\r\n-->\r\n# 手で置いた\r\n保存\r\n`);
});

test("trash hands the file to the OS trash, and restore recreates it without overwriting", async t => {
  const sent: string[] = [];
  const notes = new storage.Notes(await tempProfile(t), async (file: string) => { sent.push(file); await fs.rm(file); });
  await notes.list([encode([{ text: "最初" }])]);
  const created = await notes.create();
  await notes.save(created.id, encode([{ text: "消すメモ" }, { text: "本文" }]));
  const original = notes.path(created.id);
  const token = await notes.trash(created.id);
  assert.deepEqual(sent, [original]);
  await assert.rejects(() => notes.open(created.id), { code: "ENOENT" });
  await fs.writeFile(path.join(notes.library, "消すメモ.poem"), "<!-- poem 1\n-->\n# 消すメモ\n\n");
  const restored = await notes.restore(created.id, token);
  assert.equal(restored.title, "消すメモ");
  assert.equal(path.basename(notes.path(created.id)), "消すメモ 2.poem");
  assert.match(restored.text, /本文/);
  await assert.rejects(() => notes.restore(created.id, token), { code: "EEXIST" });
  await assert.rejects(() => notes.open("../notes.json"), { code: "ENOENT" });
});

test("an untitled note is listed with its text so the editor can build a preview", async t => {
  const notes = new storage.Notes(await tempProfile(t), (file: string) => fs.rm(file, { recursive: true }));
  await notes.list([encode([{ text: "最初" }])]);
  const created = await notes.create();
  await notes.save(created.id, encode([{ text: "" }, { text: "" }, { text: "  書き出し  " }]));
  assert.deepEqual(await names(notes.library), ["最初.poem", "無題.poem"]);
  const untitled = (await notes.list()).notes.find((item: { id: string }) => item.id === created.id);
  assert.equal(untitled.title, "");
  assert.equal(textPreview(untitled.text), "書き出し");
  await notes.save(created.id, encode([{ text: "題" }, { text: "書き出し" }]));
  assert.equal((await notes.list()).notes.find((item: { id: string }) => item.id === created.id).text, undefined);
});

test("groups are directories holding note files, and notes move between them", async t => {
  const notes = new storage.Notes(await tempProfile(t), (file: string) => fs.rm(file, { recursive: true }));
  const [first] = (await notes.list([encode([{ text: "最初のメモ" }, { text: "本文" }])])).notes;
  await notes.createGroup("日記");
  await assert.rejects(() => notes.createGroup("日記"), { code: "EEXIST" });
  for (const bad of ["", "../x", "a/b", ".hidden", " pad", "x.poem", "あ".repeat(86), "a\0b"]) await assert.rejects(() => notes.createGroup(bad));

  const created = await notes.create("日記");
  assert.equal(created.group, "日記");
  await notes.save(created.id, encode([{ text: "最初のメモ" }]));
  await notes.move(first.id, "日記");
  assert.deepEqual(await names(path.join(notes.library, "日記")), ["最初のメモ 2.poem", "最初のメモ.poem"]);
  await notes.save(first.id, encode([{ text: "移動後に編集" }, { text: "本文" }]));

  const restarted = new storage.Notes(notes.profile, (file: string) => fs.rm(file, { recursive: true }));
  const listed = await restarted.list();
  assert.deepEqual(listed.groups, ["日記"]);
  assert.deepEqual(listed.notes.map((item: { group: string }) => item.group), ["日記", "日記"]);
  assert.equal((await restarted.open(first.id)).title, "移動後に編集");

  await assert.rejects(() => restarted.deleteGroup("日記"));
  await restarted.renameGroup("日記", "記録");
  assert.equal((await restarted.open(first.id)).group, "記録");
  const token = await restarted.trash(created.id);
  assert.equal((await restarted.restore(created.id, token, "記録")).group, "記録");
  const lost = await restarted.trash(created.id);
  assert.equal((await restarted.restore(created.id, lost, "消えたグループ")).group, "");

  await restarted.move(first.id, "");
  await restarted.deleteGroup("記録");
  assert.deepEqual((await restarted.list()).groups, []);
  assert.equal(await restarted.createGroup("が".normalize("NFD")), "が".normalize("NFC"));
  await restarted.createGroup("b");
  await assert.rejects(() => restarted.renameGroup("b", "が"), { code: "EEXIST" });
  assert.equal(await restarted.renameGroup("b", "B"), "B");
});

test("deleting a group sends the empty directory to the OS trash and refuses a non-empty one", async t => {
  const sent: string[] = [];
  const notes = new storage.Notes(await tempProfile(t), async (file: string) => { sent.push(file); await fs.rm(file, { recursive: true }); });
  await notes.list([encode([{ text: "最初" }])]);
  const first = (await notes.list()).notes[0];
  await notes.createGroup("箱");
  await notes.move(first.id, "箱");
  await assert.rejects(() => notes.deleteGroup("箱"), { code: "ENOTEMPTY" });
  assert.deepEqual(sent, []);
  await notes.move(first.id, "");
  const directory = path.join(notes.library, "箱");
  await fs.writeFile(path.join(directory, ".DS_Store"), "");
  await notes.deleteGroup("箱");
  assert.deepEqual(sent, [directory]);
});

test("a failing OS trash leaves the note in place, and unknown tokens cannot be restored", async t => {
  const notes = new storage.Notes(await tempProfile(t), async () => { throw new Error("no trash"); });
  await notes.list([encode([{ text: "残る" }])]);
  const created = await notes.create();
  await assert.rejects(() => notes.trash(created.id), /no trash/);
  assert.equal((await notes.open(created.id)).id, created.id);
  await assert.rejects(() => notes.restore(randomUUID(), randomUUID()), /Trash entry not found/);
});

test("the first note of an empty library starts in prose mode, also after the desktop save adds its ID", () => {
  assert.equal(decodeNoteFile(blankNote).mode, "prose");
  assert.match(storage.compose(blankNote, randomUUID()).text, /\nmode: prose\n/);
});

test("the document mode is written for both modes and read back", () => {
  const rows: Row[] = [{ text: "題" }, { text: "本文" }];
  const outline = encodeNote(makeState(rows));
  assert.equal(outline, "<!-- poem 1\nmode: outline\n-->\n# 題\n本文\n");
  const prose = encodeNote(makeState(rows, "prose"));
  assert.equal(prose, "<!-- poem 1\nmode: prose\n-->\n# 題\n本文\n");
  assert.equal(decodeNoteFile(outline).mode, "outline");
  assert.equal(decodeNoteFile(prose).mode, "prose");
  assert.deepEqual(decodeNoteFile(prose).rows, decodeNote(prose));
  assert.throws(() => decodeNote("<!-- poem 1\nmode: draft\n-->\n# 題\n"));
});

test("saving takes the mode from the editor text and keeps the other header keys of the file", async t => {
  const notes = new storage.Notes(await tempProfile(t), (file: string) => fs.rm(file, { recursive: true }));
  await notes.list([encode([{ text: "最初" }])]);
  const id = "dd8882b1-59f8-4c06-ae94-22912071c03e";
  const file = path.join(notes.library, "手で置いた.poem");
  await fs.writeFile(file, `<!-- poem 1\nfuture: 残す\nmode: outline\nid: ${id}\n-->\n# 手で置いた\n本文\n`);
  await notes.list();
  const rows: Row[] = [{ text: "手で置いた" }, { text: "保存" }];
  await notes.save(id, encodeNote(makeState(rows, "prose")));
  assert.equal(await fs.readFile(file, "utf8"), `<!-- poem 1\nid: ${id}\nmode: prose\nfuture: 残す\n-->\n# 手で置いた\n保存\n`);
  // outline に戻すと、mode: outline と書く。
  await notes.save(id, encodeNote(makeState(rows)));
  assert.equal(await fs.readFile(file, "utf8"), `<!-- poem 1\nid: ${id}\nmode: outline\nfuture: 残す\n-->\n# 手で置いた\n保存\n`);
  // prose のファイルは一覧に読み込める。新しいメモは prose で、空の段落から始まる。
  await notes.save(id, encodeNote(makeState(rows, "prose")));
  assert.match((await notes.open(id)).text, /mode: prose/);
  assert.match((await notes.create()).text, /\nmode: prose\n-->\n# 無題のメモ\n\n$/);
  // mode のない文字列(以前の形式のサンプルなど)は、mode を足さずに残す。
  assert.equal(storage.compose("<!-- poem 1\n-->\n# 題\nトピック\n", id).text, `<!-- poem 1\nid: ${id}\n-->\n# 題\nトピック\n`);
  assert.throws(() => storage.compose("<!-- poem 1\nmode: bad\n-->\n# 題\n", id), /Invalid note mode/);
  assert.equal(storage.compose("<!-- poem 1\nmode: prose\n-->\n# 題\n本文\n", id).text, `<!-- poem 1\nid: ${id}\nmode: prose\n-->\n# 題\n本文\n`);
});

test("encodeNoteAsync matches encodeNote across chunked code blocks, abort, and urgent completion", async () => {
  const rows: Row[] = [
    { text: "チャンク検証" },
    { text: "段落1" },
    { text: "code-1", style: { kind: "code", depth: 0, lang: "js" } },
    { text: "code-2 ```", style: { kind: "code", depth: 0, lang: "js" } },
    { text: "code-3", style: { kind: "code", depth: 0, lang: "js" } },
    { text: "段落2", spans: [{ mark: "bold", from: 0, to: 2, value: true }] },
    { text: "項目", style: { kind: "text", depth: 1 } },
    { text: "code-b1", style: { kind: "code", depth: 1 } },
    { text: "code-b2", style: { kind: "code", depth: 1 } },
    { text: "段落3" },
    { text: "段落4" },
  ];
  const state = makeState(rows, "prose");
  let yields = 0;
  const asyncText = await encodeNoteAsync(state, {
    chunkLines: 2,
    yieldToMain: async () => { yields++; },
  });
  assert.equal(asyncText, encodeNote(state));
  assert.ok(yields >= 2);

  // タイトルのみの文書でも一致する。
  const titleOnly = makeState([{ text: "題だけ" }]);
  assert.equal(await encodeNoteAsync(titleOnly, { chunkLines: 2 }), encodeNote(titleOnly));

  // 途中で中断されたら undefined を返し、残りのチャンクは処理しない。
  let steps = 0;
  const aborted = await encodeNoteAsync(state, {
    chunkLines: 2,
    shouldAbort: () => steps >= 1,
    yieldToMain: async () => { steps++; },
  });
  assert.equal(aborted, undefined);
  assert.equal(steps, 1);

  // shouldYield が false になったら以降の譲りを省いて一気に完了する。
  let urgentYields = 0;
  const completed = await encodeNoteAsync(state, {
    chunkLines: 2,
    shouldYield: () => urgentYields === 0,
    yieldToMain: async () => { urgentYields++; },
  });
  assert.equal(completed, encodeNote(state));
  assert.equal(urgentYields, 1);

  // 10万行サンプルでも encodeNote と完全一致する。
  const longState = makeState(makeLongSample(), "outline");
  let longYields = 0;
  const longResult = await encodeNoteAsync(longState, {
    chunkLines: 1500,
    yieldToMain: async () => { longYields++; },
  });
  assert.equal(longResult, encodeNote(longState));
  assert.ok(longYields > 50);
});
