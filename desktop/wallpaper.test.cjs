const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { Wallpaper, readCliWallpaperFiles } = require("./wallpaper.cjs");

async function readRecord(store) {
  return JSON.parse(await fs.readFile(store.current, "utf8"));
}

test("複数の画像をそのまま保存し、元ファイル削除後も選択・個別削除・再読み込みができる", async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "poem-wallpaper-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const sourceA = path.join(directory, "a.png");
  const bytesA = Buffer.from("image-a");
  const bytesB = Buffer.from("image-b");
  const bytesC = Buffer.from("image-c");
  await fs.writeFile(sourceA, bytesA);

  const store = new Wallpaper(path.join(directory, "app"));
  assert.deepEqual(await store.list(), { items: [], active: null });

  const itemA = await store.add(await fs.readFile(sourceA), "image/png", "a.png");
  await fs.rm(sourceA);
  const itemB = await store.add(bytesB, "image/webp", "b.webp");
  const itemC = await store.add(bytesC, "image/jpeg", "c.jpg");

  assert.equal(itemA.name, "a.png");
  assert.equal(itemA.url, `data:image/png;base64,${bytesA.toString("base64")}`);
  assert.deepEqual(await fs.readFile(path.join(store.directory, itemA.id)), bytesA);

  // 新しいインスタンスから読み直しても一覧と選択状態（最後に追加した C）が保たれる。
  const reloaded = new Wallpaper(path.join(directory, "app"));
  const listed = await reloaded.list();
  assert.equal(listed.active, itemC.id);
  assert.deepEqual(listed.items.map(i => i.id), [itemA.id, itemB.id, itemC.id]);
  assert.deepEqual(listed.items.map(i => i.name), ["a.png", "b.webp", "c.jpg"]);

  // 選択を B に切り替える。
  await reloaded.select(itemB.id);
  assert.equal((await reloaded.list()).active, itemB.id);

  // 順番を C, A, B に入れ替えて永続化できる。不正な並びは拒否する。
  await reloaded.reorder([itemC.id, itemA.id, itemB.id]);
  const reordered = await new Wallpaper(path.join(directory, "app")).list();
  assert.deepEqual(reordered.items.map(i => i.id), [itemC.id, itemA.id, itemB.id]);
  assert.equal(reordered.active, itemB.id);
  await assert.rejects(reloaded.reorder([itemC.id, itemA.id]), /does not match/);
  await reloaded.reorder([itemA.id, itemB.id, itemC.id]);

  // 選択中の B を削除すると、同じ位置に来た C が選択される。
  const afterRemoveB = await reloaded.remove(itemB.id);
  assert.equal(afterRemoveB.active, itemC.id);
  assert.deepEqual((await reloaded.list()).items.map(i => i.id), [itemA.id, itemC.id]);

  // 末尾の選択中 C を削除すると、前の A が選択される。
  const afterRemoveC = await reloaded.remove(itemC.id);
  assert.equal(afterRemoveC.active, itemA.id);

  // 最後の A を削除すると空になる。
  const afterRemoveA = await reloaded.remove(itemA.id);
  assert.equal(afterRemoveA.active, null);
  assert.deepEqual(await reloaded.list(), { items: [], active: null });
});

test("旧形式（単一壁紙の current.json）を自動で複数形式として読み込める", async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "poem-wallpaper-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const store = new Wallpaper(directory);
  await fs.mkdir(store.directory, { recursive: true });
  const legacyId = randomUUID();
  const bytes = Buffer.from("legacy-png");
  await fs.writeFile(path.join(store.directory, legacyId), bytes);
  await fs.writeFile(store.current, JSON.stringify({ file: legacyId, type: "image/png" }));

  const listed = await store.list();
  assert.equal(listed.active, legacyId);
  assert.equal(listed.items.length, 1);
  assert.equal(listed.items[0].id, legacyId);
  assert.equal(listed.items[0].url, `data:image/png;base64,${bytes.toString("base64")}`);

  // 追加すると旧画像も保ったまま v2 形式へ移行される。
  const added = await store.add(Buffer.from("new-jpg"), "image/jpeg", "new.jpg");
  const record = await readRecord(store);
  assert.equal(record.version, 2);
  assert.equal(record.active, added.id);
  assert.deepEqual(record.items.map(i => i.id), [legacyId, added.id]);
});

test("形式や20MBの上限でファイルを拒否せず、MIME未指定でも保存できる", async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "poem-wallpaper-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const store = new Wallpaper(directory);
  const bytes = Buffer.alloc(21 * 1024 * 1024, 1);
  const added = await store.add(bytes);
  assert.deepEqual(await fs.readFile(path.join(store.directory, added.id)), bytes);
  assert.equal(await store.read(), added.url);
  await store.save(Buffer.from("browser decides whether this is an image"), "text/plain");
  assert.equal(await store.read(), `data:text/plain;base64,${Buffer.from("browser decides whether this is an image").toString("base64")}`);
});

test("画像追加の公開に失敗したら、以前のコレクションを保持し孤立ファイルを残さない", async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "poem-wallpaper-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const store = new Wallpaper(directory);
  const previous = await store.add(Buffer.from("previous svg"), "image/svg+xml", "prev.svg");
  const writeFile = fs.writeFile;
  t.mock.method(fs, "writeFile", async (file, ...args) => {
    if (String(file).endsWith(".tmp")) throw Object.assign(new Error("disk full"), { code: "ENOSPC" });
    return writeFile(file, ...args);
  });
  await assert.rejects(store.add(Buffer.from("next webp"), "image/webp", "next.webp"), { code: "ENOSPC" });
  const listed = await new Wallpaper(directory).list();
  assert.equal(listed.active, previous.id);
  assert.deepEqual(listed.items.map(i => i.id), [previous.id]);
  assert.deepEqual((await fs.readdir(store.directory)).sort(), [previous.id, "current.json"].sort());
});

test("削除の確定に失敗したら画像を保持し、確定後の掃除失敗では復活させない", async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "poem-wallpaper-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const store = new Wallpaper(directory);
  const previous = await store.add(Buffer.from("previous"), "image/png", "prev.png");
  const rename = t.mock.method(fs, "rename", async () => { throw new Error("rename failed"); });
  await assert.rejects(store.remove(previous.id), /rename failed/);
  assert.equal((await store.list()).active, previous.id);
  rename.mock.restore();
  const rm = fs.rm;
  const cleanup = t.mock.method(fs, "rm", async (file, ...args) => {
    if (!String(file).endsWith(".tmp")) throw new Error("cleanup failed");
    return rm(file, ...args);
  });
  assert.deepEqual(await store.remove(previous.id), { active: null });
  assert.deepEqual(await new Wallpaper(directory).list(), { items: [], active: null });
  cleanup.mock.restore();
});

test("readCliWallpaperFiles は MIME 判定・symlink 実体・サイズ上限・枚数上限・--name を検証する", async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "poem-wp-cli-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));

  const png = path.join(dir, "a.PNG");
  const webp = path.join(dir, "b.webp");
  const txt = path.join(dir, "note.txt");
  const badLink = path.join(dir, "fake.png");
  const goodLink = path.join(dir, "alias.png");
  await fs.writeFile(png, Buffer.from("12345"));
  await fs.writeFile(webp, Buffer.from("123456"));
  await fs.writeFile(txt, Buffer.from("text"));
  await fs.symlink(txt, badLink);
  await fs.symlink(webp, goodLink);

  // 単一ファイル + --name
  const one = await readCliWallpaperFiles([png], "夕焼け");
  assert.equal(one.ok, true);
  assert.equal(one.files.length, 1);
  assert.equal(one.files[0].type, "image/png");
  assert.equal(one.files[0].name, "夕焼け");
  assert.equal(one.files[0].fileName, "a.PNG");

  // 正常な symlink は実体の MIME を使う
  const linked = await readCliWallpaperFiles([goodLink]);
  assert.equal(linked.ok, true);
  assert.equal(linked.files[0].type, "image/webp");
  assert.equal(linked.files[0].name, "alias.png");

  // 非画像への symlink は拒否
  const badLinked = await readCliWallpaperFiles([badLink]);
  assert.equal(badLinked.ok, false);
  assert.match(badLinked.error, /実体が対応画像形式ではありません/);

  // 複数ファイル + --name は拒否
  const multiName = await readCliWallpaperFiles([png, webp], "dup");
  assert.equal(multiName.ok, false);
  assert.match(multiName.error, /1ファイルずつ/);

  // 枚数上限・単体サイズ上限・合計サイズ上限
  const tooMany = await readCliWallpaperFiles([png, webp], "", { maxFiles: 1 });
  assert.equal(tooMany.ok, false);
  assert.match(tooMany.error, /1 枚まで/);

  const tooBig = await readCliWallpaperFiles([webp], "", { maxFileBytes: 5 });
  assert.equal(tooBig.ok, false);
  assert.match(tooBig.error, /ファイルサイズが大きすぎます/);

  const totalBig = await readCliWallpaperFiles([png, webp], "", { maxFileBytes: 10, maxTotalBytes: 10 });
  assert.equal(totalBig.ok, false);
  assert.match(totalBig.error, /合計ファイルサイズが大きすぎます/);
});
