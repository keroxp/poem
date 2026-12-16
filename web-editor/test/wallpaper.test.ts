import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { isSupportedWallpaperName, saveWallpaperFile, UnsupportedWallpaperError } from "../src/wallpaper.ts";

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
