import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import storage from "../../desktop/notes.cjs";

const tempProfile = async (t: { after(fn: () => unknown): void }) => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), "poem-save-test-"));
  t.after(() => fs.rm(profile, { recursive: true, force: true }));
  return profile;
};
const names = async (directory: string) => (await fs.readdir(directory)).filter(name => !name.startsWith(".")).sort();
const editorText = (title: string, body = "本文") => `<!-- poem 1\n-->\n# ${title}\n${body}\n`;
const seed = editorText("最初");

const setup = async (t: { after(fn: () => unknown): void }) => {
  const notes = new storage.Notes(await tempProfile(t), (file: string) => fs.rm(file, { recursive: true }));
  const first = (await notes.list([seed])).notes[0];
  return { notes, id: first.id as string };
};

test("saving after the file was deleted recreates it", async t => {
  const { notes, id } = await setup(t);
  await fs.rm(notes.path(id));
  const summary = await notes.save(id, editorText("作り直し"));
  assert.equal(summary.title, "作り直し");
  assert.deepEqual(await names(notes.library), ["作り直し.poem"]);
  assert.equal(notes.path(id), path.join(notes.library, "作り直し.poem"));
  assert.equal((await notes.open(id)).title, "作り直し");
  // 続けて保存できる。
  await notes.save(id, editorText("作り直し", "続き"));
  assert.deepEqual(await names(notes.library), ["作り直し.poem"]);
});

test("a deleted file in a group is recreated in that group, or at the top when the group is gone", async t => {
  const { notes } = await setup(t);
  await notes.createGroup("箱");
  const inGroup = await notes.create("箱");
  await fs.rm(notes.path(inGroup.id));
  await notes.save(inGroup.id, editorText("箱の中"));
  assert.deepEqual(await names(path.join(notes.library, "箱")), ["箱の中.poem"]);
  await fs.rm(path.join(notes.library, "箱"), { recursive: true });
  await notes.save(inGroup.id, editorText("箱の中"));
  assert.equal(path.dirname(notes.path(inGroup.id)), notes.library);
  await fs.writeFile(path.join(notes.library, "別.poem"), "x");
  await fs.rm(notes.path(inGroup.id));
  await fs.writeFile(path.join(notes.library, "同名.poem"), "x");
  await notes.save(inGroup.id, editorText("同名"));
  assert.equal(path.basename(notes.path(inGroup.id)), "同名 2.poem");
});

test("saving after the file was renamed externally creates a new file for the title", async t => {
  const { notes, id } = await setup(t);
  const old = notes.path(id);
  await fs.rename(old, path.join(notes.library, "外で改名.poem"));
  await notes.save(id, editorText("最初", "編集"));
  assert.equal(notes.path(id), path.join(notes.library, "最初.poem"));
  assert.match(await fs.readFile(notes.path(id), "utf8"), /編集/);
});

test("renaming a group with an NFD directory name updates the paths of its notes", async t => {
  const { notes } = await setup(t);
  const nfd = "が".normalize("NFD");
  await fs.mkdir(path.join(notes.library, nfd));
  const probe = await fs.lstat(path.join(notes.library, "が".normalize("NFC"))).catch(() => undefined);
  if (!probe) return t.skip("the file system distinguishes normalization forms");
  await fs.writeFile(path.join(notes.library, nfd, "中.poem"),
    `<!-- poem 1\nid: 11111111-1111-4111-8111-111111111111\n-->\n# 中\n\n`);
  const listed = await notes.list([seed]);
  const inner = listed.notes.find((note: any) => note.title === "中");
  await notes.renameGroup("が", "ぎ");
  const file = notes.path(inner.id);
  assert.equal(path.dirname(file), path.join(notes.library, "ぎ"));
  await notes.save(inner.id, editorText("中", "保存"));
  assert.deepEqual(await names(path.join(notes.library, "ぎ")), ["中.poem"]);
  assert.match(await fs.readFile(file, "utf8"), /保存/);
});

test("saving over an external change keeps the external content in its own file", async t => {
  const { notes, id } = await setup(t);
  const file = notes.path(id);
  const external = (await fs.readFile(file, "utf8")).replace("本文", "外部の内容と長さを変える");
  await fs.writeFile(file, external);
  const summary = await notes.save(id, editorText("最初", "アプリの内容"));
  assert.equal(summary.conflict, true);
  assert.equal(await fs.readFile(file, "utf8"), external);
  assert.deepEqual(await names(notes.library), ["最初 (競合).poem", "最初.poem"]);
  assert.equal(notes.path(id), path.join(notes.library, "最初 (競合).poem"));
  assert.match(await fs.readFile(notes.path(id), "utf8"), /アプリの内容/);
  // 以後は競合ファイルへ通常どおり保存され、外部のファイルは変わらない。
  const again = await notes.save(id, editorText("最初", "さらに"));
  assert.equal(again.conflict, undefined);
  assert.deepEqual(await names(notes.library), ["最初 (競合).poem", "最初.poem"]);
  assert.equal(await fs.readFile(file, "utf8"), external);
});

test("normal saves are not treated as conflicts", async t => {
  const { notes, id } = await setup(t);
  for (const body of ["一", "二", "三"]) assert.equal((await notes.save(id, editorText("最初", body))).conflict, undefined);
  await notes.open(id);
  assert.equal((await notes.save(id, editorText("最初", "四"))).conflict, undefined);
  assert.deepEqual(await names(notes.library), ["最初.poem"]);
});

test("listing without seeds does not create the library", async t => {
  const notes = new storage.Notes(await tempProfile(t), (file: string) => fs.rm(file, { recursive: true }));
  const listed = await notes.list();
  assert.equal(listed.empty, true);
  await assert.rejects(fs.readdir(notes.library));
});

test("every seed is written and the last one is the newest", async t => {
  const notes = new storage.Notes(await tempProfile(t), (file: string) => fs.rm(file, { recursive: true }));
  const listed = await notes.list([editorText("あ"), editorText("い"), editorText("う")]);
  assert.deepEqual(await names(notes.library), ["あ.poem", "い.poem", "う.poem"]);
  assert.deepEqual(listed.notes.map((item: { title: string }) => item.title), ["う", "い", "あ"]);
});
