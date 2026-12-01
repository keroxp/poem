const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { Wallpaper } = require("./wallpaper.cjs");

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
  assert.deepEqual(await fs.readFile(store.file), bytes);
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
  assert.deepEqual(await fs.readFile(store.file), bytes);
  await fs.rm(store.file + ".type");
  assert.equal(await store.read(), url);
  await store.save(Buffer.from("browser decides whether this is an image"), "text/plain");
  assert.equal(await store.read(), `data:text/plain;base64,${Buffer.from("browser decides whether this is an image").toString("base64")}`);
});
