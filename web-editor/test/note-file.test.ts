import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { EditorState } from "@codemirror/state";
import storage from "../../desktop/notes.cjs";
import type { Row } from "../src/note.ts";
import { createNote } from "../src/note.ts";
import { bodyIsEmpty, bodyPreview, decodeRows, encodeNote, fileBodyIsEmpty } from "../src/note-file.ts";

const id = "dd8882b1-59f8-4c06-ae94-22912071c03e";
const makeState = (rows: Row[]) => {
  const { doc, extension } = createNote(rows);
  return EditorState.create({ doc, extensions: [extension] });
};

test("Poem v1 keeps underline, emphasis dots and ruby readings", () => {
  const state = makeState([
    { text: "メモ" },
    { text: "漢字と強調と下線", spans: [
      { mark: "ruby", from: 0, to: 2, value: "かんじ" },
      { mark: "emphasis", from: 3, to: 5, value: true },
      { mark: "underline", from: 6, to: 8, value: true },
    ] },
  ]);
  const file = encodeNote(state, id, Date.UTC(2001, 0, 1));
  const runs = file.note.content.roots[0]!.runs!;
  assert.deepEqual(runs.map(run => [run.text, run.decorations, run.ruby]), [
    ["漢字", [], "かんじ"], ["と", [], undefined], ["強調", ["emphasis"], undefined],
    ["と", [], undefined], ["下線", ["underline"], undefined],
  ]);
  assert.deepEqual(decodeRows(file.note)[1].spans, [
    { mark: "ruby", from: 0, to: 2, value: "かんじ" },
    { mark: "emphasis", from: 3, to: 5, value: true },
    { mark: "underline", from: 6, to: 8, value: true },
  ]);
  assert.deepEqual(encodeNote(makeState(decodeRows(file.note)), id, Date.UTC(2001, 0, 1)), file);
});

test("Poem v1 keeps nesting, inline formatting, explicit links and suppressed links", () => {
  const state = makeState([
    { text: "メモ" },
    { text: "引用", style: { kind: "quote", depth: 0 } },
    { text: "📚続き", style: { kind: "text", depth: 2, number: 4 }, spans: [
      { mark: "bold", from: 0, to: 2, value: true },
      { mark: "link", from: 0, to: 4, value: "https://example.org/" },
    ] },
    { text: "https://example.org/", style: { kind: "code", depth: 0 }, spans: [
      { mark: "link", from: 0, to: 20, value: false },
    ] },
    { text: "" },
  ]);
  const now = Date.UTC(2001, 0, 1) + 3600_000;
  const file = encodeNote(state, id, now);
  assert.equal(file.version, 1);
  assert.equal(file.note.modified, 3600);
  const rows = decodeRows(file.note);
  assert.deepEqual(rows[2].style, { kind: "text", depth: 2, number: 4 });
  assert.deepEqual(rows[2].spans, [
    { mark: "bold", from: 0, to: 2, value: true },
    { mark: "link", from: 0, to: 4, value: "https://example.org/" },
  ]);
  assert.deepEqual(encodeNote(makeState(rows), id, now), file);
});

test("file library retains stable names, reopens edits, and restores trash without overwrite", async t => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), "poem-file-test-"));
  t.after(() => fs.rm(profile, { recursive: true, force: true }));
  const notes = new storage.Notes(profile);
  const seed = encodeNote(makeState([{ text: "最初のメモ" }, { text: "本文" }]), id);
  const first = await notes.list(seed);
  assert.equal(first.notes[0].id, id);
  assert.equal(path.basename(await notes.existingPath(id)), id + ".poem");
  const created = await notes.create();
  const file = encodeNote(makeState([{ text: "改名済み" }, { text: "保存した本文" }]), created.id);
  await notes.save(file);
  const restarted = new storage.Notes(profile);
  assert.equal((await restarted.open(created.id)).title, "改名済み");
  await assert.rejects(() => restarted.open("../notes.json"));

  const token = await restarted.trash(created.id);
  await assert.rejects(() => restarted.open(created.id), { code: "ENOENT" });
  const location = restarted.path(created.id);
  await fs.writeFile(location, JSON.stringify(file));
  await assert.rejects(() => restarted.restore(created.id, token), { code: "EEXIST" });
  await fs.unlink(location);
  assert.deepEqual(await restarted.restore(created.id, token), { ...file.note, group: "" });

  await fs.writeFile(path.join(restarted.library, "broken.narrative"), "{");
  const list = await restarted.list(seed);
  assert.equal(list.skipped, 1);
  assert.equal(list.notes.length, 2);
});

test("rollout uses existing Notes and migrates older libraries without modifying the source", async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "poem-migration-test-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const trial = new storage.Notes(path.join(root, "trial"));
  const source = encodeNote(makeState([{ text: "試作版のメモ" }, { text: "保存した本文" }]), id);
  await trial.list(source);
  const legacyFile = path.join(trial.library, id + ".narrative");
  await fs.rename(trial.path(id), legacyFile);
  const trialBytes = await fs.readFile(legacyFile);
  const profile = path.join(root, "original");
  const migrated = new storage.Notes(profile, trial.profile);
  const seed = encodeNote(makeState([{ text: "サンプル" }]), id);
  assert.equal((await migrated.list(seed)).notes[0].title, "試作版のメモ");
  const migratedFile = path.join(migrated.library, id + ".narrative");
  assert.equal(await migrated.existingPath(id), migratedFile);
  assert.deepEqual(await fs.readFile(migratedFile), trialBytes);
  assert.deepEqual(await fs.readFile(legacyFile), trialBytes);

  const updated = { ...source, note: { ...source.note, title: "編集した旧形式のメモ" } };
  await migrated.save(updated);
  const token = await migrated.trash(id);
  await assert.rejects(() => migrated.open(id), { code: "ENOENT" });
  await fs.writeFile(migrated.path(id), trialBytes);
  await assert.rejects(() => migrated.restore(id, token), { code: "EEXIST" });
  await fs.unlink(migrated.path(id));
  assert.deepEqual(await migrated.restore(id, token), { ...updated.note, group: "" });
  assert.equal(await migrated.existingPath(id), migratedFile);
  assert.deepEqual(await migrated.open(id), updated.note);

  const aggregate = path.join(root, "aggregate");
  await fs.mkdir(aggregate);
  const previous = { ...seed.note, title: "旧 notes.json から移行" };
  const legacy = path.join(aggregate, "notes.json");
  const legacyBytes = JSON.stringify([previous]);
  await fs.writeFile(legacy, legacyBytes);
  const canonical = new storage.Notes(aggregate, trial.profile);
  assert.equal((await canonical.list(seed)).notes[0].title, previous.title);
  assert.equal(await fs.readFile(legacy, "utf8"), legacyBytes);
  const existing = encodeNote(makeState([{ text: "既存の現行版" }]), id);
  await canonical.save(existing);
  const existingBytes = await fs.readFile(canonical.path(id));
  assert.equal((await canonical.list(seed)).notes[0].title, "既存の現行版");
  assert.deepEqual(await fs.readFile(canonical.path(id)), existingBytes);
});

test("an untitled note is listed by the first non-empty body line", async () => {
  assert.equal(bodyPreview(makeState([{ text: "" }, { text: "" }, { text: "  最初の行  " }, { text: "次" }]).doc), "最初の行");
  assert.equal(bodyPreview(makeState([{ text: "" }, { text: "" }]).doc), "");

});

test("the file library lists an untitled note with a preview, and drops it once titled", async t => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), "poem-preview-"));
  t.after(() => fs.rm(profile, { recursive: true, force: true }));
  const notes = new storage.Notes(profile);
  await notes.list(encodeNote(makeState([{ text: "最初のメモ" }, { text: "本文" }]), id));
  const created = await notes.create();
  await notes.save(encodeNote(makeState([{ text: "" }, { text: "" }, { text: "  書き出し  " }]), created.id));
  const untitled = (await notes.list()).notes.find((item: { id: string }) => item.id === created.id);
  assert.deepEqual([untitled.title, untitled.preview], ["", "書き出し"]);
  await notes.save(encodeNote(makeState([{ text: "題" }, { text: "書き出し" }]), created.id));
  assert.equal((await notes.list()).notes.find((item: { id: string }) => item.id === created.id).preview, "");
});

test("a note whose body has only blank lines counts as empty", () => {
  assert.equal(bodyIsEmpty(makeState([{ text: "題" }, { text: "" }, { text: "  " }]).doc), true);
  assert.equal(bodyIsEmpty(makeState([{ text: "" }, { text: "" }, { text: "本文" }]).doc), false);
  const file = (text: string) => ({ id, title: "", modified: 0, content: { roots: [{ runs: [], children: [{ runs: [{ text }], children: [] }] }] } });
  assert.equal(fileBodyIsEmpty(file(" ")), true);
  assert.equal(fileBodyIsEmpty(file("子")), false);
});

test("groups are directories holding note files, and notes move between them", async t => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), "poem-group-test-"));
  t.after(() => fs.rm(profile, { recursive: true, force: true }));
  const notes = new storage.Notes(profile);
  const seed = encodeNote(makeState([{ text: "最初のメモ" }, { text: "本文" }]), id);
  await notes.list(seed);
  await notes.createGroup("日記");
  await assert.rejects(() => notes.createGroup("日記"), { code: "EEXIST" });
  for (const bad of ["", "../x", "a/b", ".hidden", " pad"]) await assert.rejects(() => notes.createGroup(bad));

  await notes.move(id, "日記");
  assert.equal(await fs.stat(path.join(notes.library, "日記", id + ".poem")).then(() => true), true);
  await assert.rejects(() => fs.stat(path.join(notes.library, id + ".poem")), { code: "ENOENT" });
  await notes.save(encodeNote(makeState([{ text: "移動後に編集" }, { text: "本文" }]), id));
  const created = await notes.create("日記");
  assert.equal(created.group, "日記");

  const restarted = new storage.Notes(profile);
  const listed = await restarted.list(seed);
  assert.deepEqual(listed.groups, ["日記"]);
  assert.deepEqual(listed.notes.map((item: { group: string }) => item.group), ["日記", "日記"]);
  assert.equal((await restarted.open(id)).title, "移動後に編集");

  await assert.rejects(() => restarted.deleteGroup("日記"));
  await restarted.renameGroup("日記", "記録");
  assert.equal((await restarted.open(id)).title, "移動後に編集");
  const token = await restarted.trash(created.id);
  assert.equal((await restarted.restore(created.id, token, "記録")).group, "記録");
  const lost = await restarted.trash(created.id);
  assert.equal((await restarted.restore(created.id, lost, "消えたグループ")).group, "");

  await restarted.move(id, "");
  await restarted.move(created.id, "");
  await restarted.deleteGroup("記録");
  assert.deepEqual((await restarted.list()).groups, []);
});

test("group names are validated, and renaming never overwrites another group", async t => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), "poem-group-name-"));
  t.after(() => fs.rm(profile, { recursive: true, force: true }));
  const notes = new storage.Notes(profile);
  await notes.list(encodeNote(makeState([{ text: "最初" }, { text: "本文" }]), id));
  for (const bad of ["x.poem", "y.narrative", "あ".repeat(86), "a\0b"]) await assert.rejects(() => notes.createGroup(bad), { message: "Invalid group name" });
  assert.equal(await notes.createGroup("が".normalize("NFD")), "が".normalize("NFC"));
  await notes.createGroup("b");
  await assert.rejects(() => notes.renameGroup("b", "が"), { code: "EEXIST" });
  assert.equal(await notes.renameGroup("b", "B"), "B");
  await notes.move(id, "B");
  assert.equal((await notes.open(id)).id, id);
  const token = await notes.trash(id);
  assert.equal((await notes.restore(id, token, "B")).group, "B");
});
