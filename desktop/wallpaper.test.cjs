const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { Wallpaper } = require("./wallpaper.cjs");
async function asset(store) {
  const record = JSON.parse(await fs.readFile(store.current, "utf8"));
  return path.join(store.directory, record.file);
}

test("ファイルをそのままコピーし、元ファイル削除後もMIMEとともに再読み込みできる", async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "poem-wallpaper-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const source = path.join(directory, "source.svg");
  const bytes = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="8000" height="8000"></svg>');
  await fs.writeFile(source, bytes);
  const store = new Wallpaper(path.join(directory, "app"));
  assert.equal(await store.read(), null);
  const url = await store.save(await fs.readFile(source), "image/svg+xml");
  await fs.rm(source);
  assert.deepEqual(await fs.readFile(await asset(store)), bytes);
  assert.equal(url, `data:image/svg+xml;base64,${bytes.toString("base64")}`);
  assert.equal(await new Wallpaper(path.join(directory, "app")).read(), url);
  await store.remove();
  assert.equal(await store.read(), null);
  await store.remove();
});

test("形式や20MBの上限でファイルを拒否せず、MIME情報のない既存ファイルも読み込む", async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "poem-wallpaper-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const store = new Wallpaper(directory);
  const bytes = Buffer.alloc(21 * 1024 * 1024, 1);
  const url = await store.save(bytes);
  assert.deepEqual(await fs.readFile(await asset(store)), bytes);
  assert.equal(await store.read(), url);
  const legacy = new Wallpaper(path.join(directory, "legacy"));
  await fs.mkdir(legacy.directory, { recursive: true });
  await fs.writeFile(legacy.file, bytes);
  assert.equal(await legacy.read(), url);
  await store.save(Buffer.from("browser decides whether this is an image"), "text/plain");
  assert.equal(await store.read(), `data:text/plain;base64,${Buffer.from("browser decides whether this is an image").toString("base64")}`);
});

test("画像とMIMEの公開に失敗したら、以前の画像・MIMEをともに保持する", async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "poem-wallpaper-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const store = new Wallpaper(directory);
  const previous = await store.save(Buffer.from("previous svg"), "image/svg+xml");
  const previousAsset = await asset(store);
  const writeFile = fs.writeFile;
  t.mock.method(fs, "writeFile", async (file, ...args) => {
    if (String(file).endsWith(".tmp")) throw Object.assign(new Error("disk full"), { code: "ENOSPC" });
    return writeFile(file, ...args);
  });
  await assert.rejects(store.save(Buffer.from("next webp"), "image/webp"), { code: "ENOSPC" });
  assert.equal(await new Wallpaper(directory).read(), previous);
  assert.equal(await asset(store), previousAsset);
  assert.deepEqual((await fs.readdir(store.directory)).sort(), [path.basename(previousAsset), "current.json"].sort());
});

test("削除の確定に失敗したら画像を保持し、確定後の掃除失敗では復活させない", async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "poem-wallpaper-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const store = new Wallpaper(directory);
  const previous = await store.save(Buffer.from("previous"), "image/png");
  const rename = t.mock.method(fs, "rename", async () => { throw new Error("rename failed"); });
  await assert.rejects(store.remove(), /rename failed/);
  assert.equal(await store.read(), previous);
  rename.mock.restore();
  await fs.writeFile(store.file, "legacy");
  const rm = fs.rm;
  const cleanup = t.mock.method(fs, "rm", async (file, ...args) => {
    if (!String(file).endsWith(".tmp")) throw new Error("cleanup failed");
    return rm(file, ...args);
  });
  assert.equal(await store.remove(), null);
  assert.equal(await new Wallpaper(directory).read(), null);
  cleanup.mock.restore();
});
