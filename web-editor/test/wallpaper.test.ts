import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { installWallpaper, isSupportedWallpaperName, saveWallpaperFile, UnsupportedWallpaperError } from "../src/wallpaper.ts";

function imageDecoder(t: TestContext, decode: () => Promise<void>) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "Image");
  let source = "";
  class FakeImage {
    set src(value: string) { source = value; }
    decode = decode;
  }
  Object.defineProperty(globalThis, "Image", { configurable: true, value: FakeImage });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "Image", previous);
    else Reflect.deleteProperty(globalThis, "Image");
  });
  const revoke = URL.revokeObjectURL.bind(URL);
  const revoked: string[] = [];
  t.mock.method(URL, "revokeObjectURL", (url: string) => { revoked.push(url); revoke(url); });
  return { revoked, get source() { return source; } };
}

test("画像をデコードできなければ保存済みの壁紙を上書きしない", async t => {
  const decoder = imageDecoder(t, async () => { throw new Error("invalid image"); });
  let stored = "previous wallpaper";
  await assert.rejects(saveWallpaperFile(new File(["broken"], "broken.png", { type: "image/png" }), async () => {
    stored = "broken";
    return stored;
  }), /invalid image/);
  assert.equal(stored, "previous wallpaper");
  assert.deepEqual(decoder.revoked, [decoder.source]);
});

test("画像のデコードが終わるまで保存せず、元のバイト列とMIMEを保存する", async t => {
  let finish!: () => void;
  const pending = new Promise<void>(resolve => { finish = resolve; });
  const decoder = imageDecoder(t, () => pending);
  const file = new File(["original image bytes"], "wallpaper.webp", { type: "image/webp" });
  let writes = 0;
  const result = saveWallpaperFile(file, async (bytes, type, name) => {
    writes++;
    assert.deepEqual(bytes, new TextEncoder().encode("original image bytes"));
    assert.equal(type, "image/webp");
    assert.equal(name, "wallpaper.webp");
    return "saved image";
  });
  assert.equal(writes, 0);
  finish();
  assert.equal(await result, "saved image");
  assert.equal(writes, 1);
  assert.deepEqual(decoder.revoked, [decoder.source]);
});

test("保存に失敗しても検証用の画像URLを解放する", async t => {
  const decoder = imageDecoder(t, async () => {});
  await assert.rejects(saveWallpaperFile(new File(["image"], "wallpaper.png"), async () => {
    throw new Error("disk full");
  }), /disk full/);
  assert.deepEqual(decoder.revoked, [decoder.source]);
});

test("未対応の拡張子は、デコードも保存もせずに弾く", async t => {
  const decoder = imageDecoder(t, async () => {});
  for (const name of ["note.txt", "icon.svg", "photo.heic", "archive", ".png.zip", "image."]) {
    let writes = 0;
    await assert.rejects(saveWallpaperFile(new File(["x"], name, { type: "image/png" }), async () => {
      writes++;
      return "saved";
    }), UnsupportedWallpaperError, name);
    assert.equal(writes, 0, name);
  }
  assert.equal(decoder.source, "");
  assert.deepEqual(decoder.revoked, []);
});

test("対応する拡張子は大文字小文字を区別せず受け付ける", () => {
  for (const name of ["a.png", "a.JPG", "a.Jpeg", "a.gif", "a.webp", "a.AVIF", "a.bmp", "my.photo.PNG"]) {
    assert.equal(isSupportedWallpaperName(name), true, name);
  }
  for (const name of ["a.txt", "png", "a.png.exe", "", "a."]) assert.equal(isSupportedWallpaperName(name), false, name);
});

test("スライドショーの再表示では1枚進み、直接選択と自動切り替えオフでは進まない", async t => {
  imageDecoder(t, async () => {});
  const root = { style: { setProperty() {} }, setAttribute() {}, removeAttribute() {}, toggleAttribute() {} };
  const globals = {
    document: { documentElement: root, addEventListener() {}, getAnimations: () => [] },
    window: { addEventListener() {} },
    getComputedStyle: () => ({}),
    localStorage: { getItem: () => null, setItem() {} },
  };
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else Reflect.deleteProperty(globalThis, key);
    });
  }

  const items = ["a", "b"].map(id => ({ id, name: id, url: id }));
  const selections: string[] = [];
  let displayed: string | null = null;
  const wallpaper = installWallpaper(
    { sync() {}, drag() {} },
    { wallpaper: async (command: string, id: string) => {
      if (command === "list") return { items, active: "b" };
      selections.push(id);
      return id;
    } } as unknown as Parameters<typeof installWallpaper>[1],
    {
      store: { sync(patch) { if (patch.slot0Src) displayed = patch.slot0Src; } },
      access: { measure: () => ({ width: 100, height: 100, naturalWidth: 200, naturalHeight: 100, complete: true }) },
    },
  );
  t.after(() => { wallpaper.setSlideshowEnabled(false); });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(displayed, "b");
  wallpaper.setSlideshowEnabled(true);
  wallpaper.setEnabled(false);
  await wallpaper.setEnabled(true);
  assert.equal(displayed, "a");
  wallpaper.setEnabled(false);
  await wallpaper.selectAndShow("a");
  assert.equal(wallpaper.visible, true);
  wallpaper.setSlideshowEnabled(false);
  wallpaper.setEnabled(false);
  await wallpaper.setEnabled(true);
  assert.deepEqual(selections, ["a"]);
  assert.equal(displayed, "a");
});

test("CLI 向け API で壁紙の追加・一覧・レイアウト更新・選択・並び替え・削除ができる", async t => {
  imageDecoder(t, async () => {});
  const root = { style: { setProperty() {} }, setAttribute() {}, removeAttribute() {}, toggleAttribute() {} };
  const store = new Map<string, string>();
  const globals = {
    document: { documentElement: root, addEventListener() {}, getAnimations: () => [] },
    window: { addEventListener() {} },
    getComputedStyle: () => ({}),
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
    },
  };
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else Reflect.deleteProperty(globalThis, key);
    });
  }

  let seq = 0;
  let storedItems: { id: string; name: string; url: string }[] = [];
  let storedActive: string | null = null;
  const wallpaper = installWallpaper(
    { sync() {}, drag() {} },
    {
      wallpaper: async (command: string, ...args: unknown[]) => {
        if (command === "list") return { items: [...storedItems], active: storedActive };
        if (command === "add") {
          const [, , name] = args as [Uint8Array, string, string];
          const id = `wp-${++seq}`;
          const item = { id, name, url: `data:image/png;base64,${id}` };
          storedItems = [...storedItems, item];
          storedActive = id;
          return item;
        }
        if (command === "select") {
          const [id] = args as [string];
          storedActive = id;
          return id;
        }
        if (command === "reorder") {
          const [ids] = args as [string[]];
          const byId = new Map(storedItems.map(i => [i.id, i]));
          storedItems = ids.map(id => byId.get(id)!);
          return ids;
        }
        if (command === "remove") {
          const [id] = args as [string | undefined];
          if (!id) {
            storedItems = [];
            storedActive = null;
            return { active: null };
          }
          const idx = storedItems.findIndex(i => i.id === id);
          storedItems = storedItems.filter(i => i.id !== id);
          if (storedActive === id) storedActive = storedItems[Math.min(idx, storedItems.length - 1)]?.id ?? null;
          return { active: storedActive };
        }
        throw new Error(`unexpected: ${command}`);
      },
    } as unknown as Parameters<typeof installWallpaper>[1],
    {
      store: { sync() {} },
      access: { measure: () => ({ width: 100, height: 100, naturalWidth: 200, naturalHeight: 100, complete: true }) },
    },
  );
  await new Promise(resolve => setImmediate(resolve));

  assert.equal(wallpaper.list().count, 0);

  // 追加（表示名とファイル名が別でも検証できる）
  const added = await wallpaper.addBuffers([
    { bytes: new Uint8Array([1, 2, 3]), type: "image/png", name: "夕焼け", fileName: "sunset.png" },
    { bytes: new Uint8Array([4, 5, 6]), type: "image/webp", name: "sea.webp", fileName: "sea.webp" },
  ]);
  assert.equal(added.count, 2);
  assert.equal(added.active, "wp-2");
  assert.deepEqual(added.added.map(a => a.name), ["夕焼け", "sea.webp"]);

  // 未対応形式は拒否し既存一覧を変えない
  await assert.rejects(
    wallpaper.addBuffers([{ bytes: new Uint8Array([1]), type: "text/plain", name: "bad.txt", fileName: "bad.txt" }]),
    /対応していない画像形式/,
  );
  assert.equal(wallpaper.list().count, 2);

  // レイアウト更新（ID 省略時はアクティブ壁紙を対象にする）
  const layoutRes = wallpaper.updateLayoutFor(null, { fit: "contain", x: 25, y: 75 });
  assert.deepEqual(layoutRes, { id: "wp-2", layout: { fit: "contain", x: 25, y: 75 } });
  assert.throws(() => wallpaper.updateLayoutFor("missing", { fit: "cover" }), /見つかりません/);

  // 選択・次/前・並び替え
  await wallpaper.selectById("wp-1", { show: true });
  assert.equal(wallpaper.list().active, "wp-1");
  await assert.rejects(wallpaper.selectById("missing"), /見つかりません/);

  await wallpaper.stepBy(1);
  assert.equal(wallpaper.list().active, "wp-2");

  await wallpaper.reorderAll(["wp-2", "wp-1"]);
  assert.deepEqual(wallpaper.list().items.map(i => i.id), ["wp-2", "wp-1"]);
  await assert.rejects(wallpaper.reorderAll(["wp-1"]), /一致しません/);

  // 個別削除と全削除
  const rmOne = await wallpaper.removeById("wp-1");
  assert.deepEqual(rmOne, { removed: ["wp-1"], active: "wp-2", count: 1 });
  await assert.rejects(wallpaper.removeById("wp-1"), /見つかりません/);
  await assert.rejects(wallpaper.stepBy(1), /2枚以上/);

  const rmAll = await wallpaper.removeById(undefined, { all: true });
  assert.deepEqual(rmAll, { removed: ["wp-2"], active: null, count: 0 });
  assert.equal(wallpaper.list().count, 0);
});

test("CLI 向け API はデコード失敗・途中保存失敗ロールバック・選択失敗ロールバック・読み込み中拒否を適切に処理する", async t => {
  let failDecode = false;
  imageDecoder(t, async () => { if (failDecode) throw new Error("corrupt image"); });
  const root = { style: { setProperty() {} }, setAttribute() {}, removeAttribute() {}, toggleAttribute() {} };
  const store = new Map<string, string>();
  const globals = {
    document: { documentElement: root, addEventListener() {}, getAnimations: () => [] },
    window: { addEventListener() {} },
    getComputedStyle: () => ({}),
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
    },
  };
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else Reflect.deleteProperty(globalThis, key);
    });
  }

  let resolveInit!: (value: { items: { id: string; name: string; url: string }[]; active: string | null }) => void;
  const initPromise = new Promise<{ items: { id: string; name: string; url: string }[]; active: string | null }>(r => { resolveInit = r; });

  let seq = 0;
  let storedItems: { id: string; name: string; url: string }[] = [];
  let storedActive: string | null = null;
  let failOnAddCount = 0;
  let addCalls = 0;
  const selectCalls: string[] = [];

  const wallpaper = installWallpaper(
    { sync() {}, drag() {} },
    {
      wallpaper: async (command: string, ...args: unknown[]) => {
        if (command === "list") return initPromise;
        if (command === "add") {
          addCalls++;
          if (failOnAddCount > 0 && addCalls === failOnAddCount) throw new Error("disk full");
          const [, , name] = args as [Uint8Array, string, string];
          const id = `wp-${++seq}`;
          const item = { id, name, url: `data:image/png;base64,${id}` };
          storedItems = [...storedItems, item];
          storedActive = id;
          return item;
        }
        if (command === "select") {
          const [id] = args as [string];
          selectCalls.push(id);
          storedActive = id;
          return id;
        }
        if (command === "remove") {
          const [id] = args as [string | undefined];
          storedItems = storedItems.filter(i => i.id !== id);
          if (storedActive === id) storedActive = storedItems[0]?.id ?? null;
          return { active: storedActive };
        }
        throw new Error(`unexpected: ${command}`);
      },
    } as unknown as Parameters<typeof installWallpaper>[1],
    {
      store: { sync() {} },
      access: { measure: () => ({ width: 100, height: 100, naturalWidth: 200, naturalHeight: 100, complete: true }) },
    },
  );

  // 初期読み込み中は list / selectById が拒否される
  assert.throws(() => wallpaper.list(), /読み込み中/);
  await assert.rejects(wallpaper.selectById("wp-1"), /読み込み中/);

  resolveInit({ items: [], active: null });
  await new Promise(resolve => setImmediate(resolve));

  // デコード失敗時は追加せず既存一覧を保つ
  failDecode = true;
  await assert.rejects(
    wallpaper.addBuffers([{ bytes: new Uint8Array([1]), type: "image/png", name: "broken.png", fileName: "broken.png" }]),
    /読み込めません/,
  );
  assert.equal(wallpaper.list().count, 0);
  failDecode = false;

  // 1枚目を正常追加
  await wallpaper.addBuffers([{ bytes: new Uint8Array([1]), type: "image/png", name: "ok.png", fileName: "ok.png" }]);
  assert.equal(wallpaper.list().count, 1);
  assert.equal(wallpaper.list().active, "wp-1");

  // 2枚同時追加の2枚目でディスク保存失敗 → 1枚目もロールバックされ元の wp-1 に戻る
  addCalls = 0;
  failOnAddCount = 2;
  await assert.rejects(
    wallpaper.addBuffers([
      { bytes: new Uint8Array([2]), type: "image/png", name: "two.png", fileName: "two.png" },
      { bytes: new Uint8Array([3]), type: "image/png", name: "three.png", fileName: "three.png" },
    ]),
    /disk full/,
  );
  failOnAddCount = 0;
  assert.deepEqual(storedItems.map(i => i.id), ["wp-1"]);
  assert.equal(storedActive, "wp-1");
  assert.equal(wallpaper.list().count, 1);
  assert.equal(wallpaper.list().active, "wp-1");

  // もう1枚追加し、非表示状態で selectById(show: false) と 選択中への show: true を検証
  await wallpaper.addBuffers([{ bytes: new Uint8Array([4]), type: "image/png", name: "four.png", fileName: "four.png" }]);
  const secondId = wallpaper.list().active!;
  wallpaper.applyPatch({ enabled: false });
  await wallpaper.selectById("wp-1", { show: false });
  assert.equal(wallpaper.list().active, "wp-1");
  assert.equal(wallpaper.list().enabled, false);
  await wallpaper.selectById("wp-1", { show: true });
  assert.equal(wallpaper.list().enabled, true);

  // selectById で renderActive（デコード）が失敗したらディスク側も前の選択へ巻き戻る
  failDecode = true;
  selectCalls.length = 0;
  await assert.rejects(wallpaper.selectById(secondId), /切り替えられませんでした/);
  failDecode = false;
  assert.deepEqual(selectCalls, [secondId, "wp-1"]);
  assert.equal(storedActive, "wp-1");
  assert.equal(wallpaper.list().active, "wp-1");
});
