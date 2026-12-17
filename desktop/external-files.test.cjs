const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { ExternalFiles } = require("./external-files.cjs");

async function tempDir() {
  return fs.mkdtemp(path.join(os.tmpdir(), "poem-ext-md-"));
}

test("Markdown ファイルを開いて編集・保存でき、改行コード(CRLF)を保つ", async () => {
  const dir = await tempDir();
  try {
    const file = path.join(dir, "draft.md");
    await fs.writeFile(file, "---\r\ntitle: test\r\n---\r\n# 見出し\r\n本文\r\n", "utf8");
    const ext = new ExternalFiles();
    const opened = await ext.openPath(file);
    assert.equal(opened.name, "draft.md");
    assert.equal(opened.text, "---\ntitle: test\n---\n# 見出し\n本文\n");

    // 同じパスを再度開くと同じ ID を返す。
    const again = await ext.openPath(file);
    assert.equal(again.id, opened.id);

    const saved = await ext.save(opened.id, "---\ntitle: test\n---\n# 見出し\n更新した本文\n");
    assert.equal(saved.saved, true);
    const disk = await fs.readFile(file, "utf8");
    assert.equal(disk, "---\r\ntitle: test\r\n---\r\n# 見出し\r\n更新した本文\r\n");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("外部で変更されていたら競合を返し、force 指定で上書きできる", async () => {
  const dir = await tempDir();
  try {
    const file = path.join(dir, "readme.markdown");
    await fs.writeFile(file, "# Initial\n", "utf8");
    const ext = new ExternalFiles();
    const opened = await ext.openPath(file);

    // 外部エディタ(VSCode 等)が書き換えた想定。
    await fs.writeFile(file, "# Modified externally\n", "utf8");
    const conflict = await ext.save(opened.id, "# Mine\n");
    assert.equal(conflict.conflict, true);
    assert.equal(await fs.readFile(file, "utf8"), "# Modified externally\n");

    const forced = await ext.save(opened.id, "# Mine\n", true);
    assert.equal(forced.saved, true);
    assert.equal(await fs.readFile(file, "utf8"), "# Mine\n");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("別名保存で保存先を更新し、close 後はアクセスを拒否する", async () => {
  const dir = await tempDir();
  try {
    const first = path.join(dir, "a.md");
    const second = path.join(dir, "b.md");
    await fs.writeFile(first, "hello\n", "utf8");
    const ext = new ExternalFiles();
    const opened = await ext.openPath(first);

    const saved = await ext.saveAs(opened.id, second, "world\n");
    assert.equal(saved.saved, true);
    assert.equal(saved.name, "b.md");
    assert.equal(await fs.readFile(second, "utf8"), "world\n");

    assert.equal(ext.close(opened.id), true);
    await assert.rejects(() => ext.save(opened.id, "after close\n"));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("非対応の拡張子やディレクトリは開けない", async () => {
  const dir = await tempDir();
  try {
    const txt = path.join(dir, "plain.txt");
    await fs.writeFile(txt, "not md\n", "utf8");
    const ext = new ExternalFiles();
    await assert.rejects(() => ext.openPath(txt));
    await assert.rejects(() => ext.openPath(dir));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("非対応の実体を指すシンボリックリンクは openPath / saveAs ともに拒否する", async () => {
  const dir = await tempDir();
  try {
    const secret = path.join(dir, "secret.txt");
    const link = path.join(dir, "fake.md");
    const real = path.join(dir, "real.md");
    await fs.writeFile(secret, "secret\n", "utf8");
    await fs.writeFile(real, "# ok\n", "utf8");
    await fs.symlink(secret, link);

    const ext = new ExternalFiles();
    await assert.rejects(() => ext.openPath(link));

    const opened = await ext.openPath(real);
    await assert.rejects(() => ext.saveAs(opened.id, link, "# overwritten\n"));
    assert.equal(await fs.readFile(secret, "utf8"), "secret\n");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("別タブで開いているパスへの saveAs を拒否し、clear() 後はディスクから再読み込みする", async () => {
  const dir = await tempDir();
  try {
    const a = path.join(dir, "a.md");
    const b = path.join(dir, "b.md");
    await fs.writeFile(a, "# A\n", "utf8");
    await fs.writeFile(b, "# B\n", "utf8");

    const ext = new ExternalFiles();
    const openedA = await ext.openPath(a);
    await ext.openPath(b);
    await assert.rejects(() => ext.saveAs(openedA.id, b, "# overwrite B\n"));
    assert.equal(await fs.readFile(b, "utf8"), "# B\n");

    // ウィンドウ再作成時(clear)のキャッシュ破棄を確認する。
    ext.clear();
    await fs.writeFile(a, "# A updated on disk\n", "utf8");
    const reopened = await ext.openPath(a);
    assert.notEqual(reopened.id, openedA.id);
    assert.equal(reopened.text, "# A updated on disk\n");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("Poem の実ファイルを開き、同じ形式で保存・別名保存できる", async () => {
  const dir = await tempDir();
  try {
    const ext = new ExternalFiles();
    const file = path.join(dir, "sample.POEM");
    const copy = path.join(dir, "copy.poem");
    const source = "<!-- poem 1\r\nmode: prose\r\n-->\r\n# 題\r\n本文\r\n";
    await fs.writeFile(file, source);
    const opened = await ext.openPath(file);
    assert.equal(opened.text, source);
    assert.equal((await ext.openPath(file)).id, opened.id);
    const edited = source.replace("本文", "更新");
    await ext.save(opened.id, edited);
    assert.equal(await fs.readFile(file, "utf8"), edited);
    await ext.saveAs(opened.id, copy, source);
    assert.equal(await fs.readFile(copy, "utf8"), source);
    assert.equal(ext.path(opened.id), await fs.realpath(copy));

    const md = path.join(dir, "other.md");
    await fs.writeFile(md, "# Markdown\n");
    const link = path.join(dir, "link.poem");
    await fs.symlink(md, link);
    await assert.rejects(ext.openPath(link));
    await assert.rejects(ext.saveAs(opened.id, link, source));
    await assert.rejects(ext.saveAs(opened.id, md, source));
    const markdown = await ext.openPath(md);
    await assert.rejects(ext.saveAs(markdown.id, file, "# Markdown\n"));
    assert.equal(await fs.readFile(md, "utf8"), "# Markdown\n");
    assert.equal(await fs.readFile(file, "utf8"), edited);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
