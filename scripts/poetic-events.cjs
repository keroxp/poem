// ./scripts/run-web.sh を起動し、poetic-toolbar.cjs と同じ環境で実行する。
const { chromium } = require("playwright-core");
const { execFileSync } = require("node:child_process");
const assert = require("node:assert/strict");
const url = execFileSync("./scripts/run-web.sh", ["--url"], { encoding: "utf8" }).trim();

async function attributes(page) {
  await page.goto(url);
  await page.locator(".desktop-note-title", { hasText: "朝の散歩" }).click();
  for (const kind of ["ruby", "link"]) {
    await page.evaluate(async () => {
      const { activeEditor } = await import("/src/active-editor.ts");
      const view = activeEditor();
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: "題名\n本文です" },
        selection: { anchor: 3, head: 5 } });
      view.focus();
    });
    await page.locator(`.pane-toolbar [data-action="${kind}"]`).click();
    const input = page.locator(kind === "ruby" ? "#ruby-reading" : "#link-address");
    if (kind === "link") {
      await input.fill("");
      await input.press("Enter");
      assert.equal(await input.getAttribute("aria-invalid"), "true");
    }
    await input.fill(kind === "ruby" ? "ほんぶん" : "https://example.com/");
    await input.press("Enter");
    await page.locator(`#${kind}-form`).waitFor({ state: "detached" });
    await page.locator(kind === "ruby" ? ".cm-content rt" : '.cm-content a[href="https://example.com/"]').waitFor({ state: "attached" });
  }
}

async function search(page) {
  await page.evaluate(async () => {
    const { activeEditor } = await import("/src/active-editor.ts");
    const view = activeEditor();
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: "題名\n春 春" }, selection: { anchor: 0 } });
    view.focus();
  });
  await page.keyboard.press("Meta+f");
  const input = page.getByRole("textbox", { name: "検索", exact: true });
  const replacement = page.getByRole("textbox", { name: "置換後の文字列" });
  const count = page.locator(".find-count");
  await input.fill("春");
  await input.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  assert.equal(await count.innerText(), "2件");
  await input.press("Enter");
  assert.equal(await count.innerText(), "1 / 2");
  await input.press("Meta+Alt+f");
  assert(await replacement.evaluate(el => el === document.activeElement));
  await replacement.fill("夏");
  await replacement.press("Enter");
  assert.equal(await count.innerText(), "1 / 1");
  await replacement.dispatchEvent("keydown", { key: "Enter", metaKey: true, altKey: true, isComposing: true });
  assert.equal(await count.innerText(), "見つかりません");
  await replacement.press("Meta+f");
  assert(await input.evaluate(el => el === document.activeElement && el.selectionEnd - el.selectionStart === 1));
  await page.locator('[data-option="regexp"]').click();
  await input.fill("[");
  assert.equal(await input.getAttribute("aria-invalid"), "true");
  await input.press("Escape");
  await page.waitForFunction(() => document.activeElement?.classList.contains("cm-content"));
}

async function settings(page) {
  await page.locator("[data-open-settings]").click();
  const design = page.locator("#settings-tab-design");
  await design.click();
  const color = page.locator('#settings-panel-design input[type="color"]').first();
  await color.fill("#abcdef");
  const reset = page.getByRole("button", { name: "テーマの配色に戻す" });
  assert(await reset.isEnabled());
  await reset.click();
  assert.notEqual(await color.inputValue(), "#abcdef");
  await design.press("ArrowLeft");
  const rules = page.locator("#settings-tab-proofreading");
  assert(await rules.evaluate(el => el === document.activeElement));
  const filter = page.locator(".proofreading-toolbar input");
  await filter.fill("動作確認用テスト");
  const rows = page.locator(".proofreading-rule-text");
  assert.equal(await rows.count(), 0);
  const actual = page.locator('.proofreading-add [name="actual"]');
  await actual.fill("動作確認用テスト");
  const replacement = page.locator('.proofreading-add [name="replacement"]');
  await replacement.fill("確認済み");
  await replacement.press("Enter");
  assert(await actual.evaluate(el => el === document.activeElement));
  assert.equal(await filter.inputValue(), "");
  await filter.fill("動作確認用テスト");
  assert.equal(await rows.count(), 1);
  const file = page.locator('.proofreading-import input[type="file"]');
  await file.setInputFiles({ name: "rules.tsv", mimeType: "text/tab-separated-values",
    buffer: Buffer.from("動作確認用テスト追加\t確認済み\n") });
  await rows.nth(1).waitFor();
  assert.equal(await file.inputValue(), "");
  await page.locator("[data-close-settings]").click();
  await page.locator("[data-open-settings]").click();
  await rules.click();
  assert.equal(await filter.inputValue(), "");
  await file.setInputFiles({ name: "bulk.tsv", mimeType: "text/tab-separated-values",
    buffer: Buffer.from(Array.from({ length: 205 }, (_, i) => `一括${i}\t変換${i}`).join("\n")) });
  await filter.fill("一括");
  const more = page.locator(".proofreading-list > button");
  await more.click();
  assert.equal(await rows.count(), 205);
  // 追加時は絞り込みだけを解除し、「もっと見る」で広げた表示範囲は保つ。
  await actual.fill("末尾のルール");
  await replacement.fill("追加済み");
  await replacement.press("Enter");
  assert.equal(await filter.inputValue(), "");
  assert.equal(await rows.last().innerText(), "末尾のルール → 追加済み");
  await filter.fill("変換");
  assert.equal(await rows.count(), 200);
  const remove = page.locator(".proofreading-rule-actions button").first();
  await remove.press("Enter");
  assert(await remove.evaluate(el => el === document.activeElement));
  assert.equal(await rows.first().innerText(), "一括1 → 変換1");

  await page.locator("#settings-tab-shortcuts").click();
  const keys = page.locator(".shortcut-keys").first();
  const original = await keys.getAttribute("aria-label");
  await keys.click();
  await page.keyboard.press("a");
  assert.match(await keys.getAttribute("aria-label"), /修飾キーが必要/);
  await page.keyboard.down("Shift");
  assert.equal(await keys.getAttribute("data-error"), "false");
  assert.equal(await keys.locator('[aria-label="Shift"]').count(), 1);
  await page.keyboard.up("Shift");
  await page.keyboard.press("Escape");
  assert.equal(await keys.getAttribute("aria-label"), original);
  assert(await keys.evaluate(el => el === document.activeElement));
  await keys.click();
  await page.keyboard.press("F9");
  assert.notEqual(await keys.getAttribute("aria-label"), original);
  await page.locator(".shortcut-row .list-row-action").first().click();
  assert.equal(await keys.getAttribute("aria-label"), original);
  await keys.click();
  await rules.click();
  assert.equal(await keys.getAttribute("data-recording"), "false");
  await rules.press("ArrowRight");
  assert(await design.evaluate(el => el === document.activeElement));
  await design.press("ArrowRight");
  assert(await page.locator("#settings-tab-window").evaluate(el => el === document.activeElement));
}

async function wallpaper(page) {
  // 一時コンテキストのモックに横長のテスト画像を読み込む。
  const buffer = await page.screenshot({ clip: { x: 0, y: 0, width: 400, height: 50 } });
  const file = page.locator('.wallpaper-settings input[type="file"]');
  await file.setInputFiles({ name: "test.png", mimeType: "image/png", buffer });
  const preview = page.locator('.wallpaper-preview[data-movable="true"]');
  await preview.waitFor();
  assert.equal(await file.inputValue(), "");
  const toggle = page.locator(".wallpaper-toggle input");
  await toggle.uncheck();
  const fit = page.locator(".wallpaper-options select");
  assert(await fit.isDisabled());
  await toggle.check();
  await fit.selectOption("contain");
  const ranges = page.locator('.wallpaper-options input[type="range"]');
  await ranges.first().fill("35");
  await ranges.last().fill("60");
  assert.deepEqual(await page.locator(".wallpaper-options output").allTextContents(), ["35%", "50%", "60%"]);
  await fit.selectOption("cover");
  await ranges.nth(1).fill("40");
  for (const end of ["pointerup", "pointercancel", "lostpointercapture"]) {
    const box = await preview.boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await preview.evaluate(el => el.addEventListener("pointerdown", e => { window.dragId = e.pointerId; }, { once: true }));
    const before = await ranges.nth(1).inputValue();
    await page.mouse.down();
    assert.equal(await preview.getAttribute("data-dragging"), "true");
    await page.mouse.move(x + box.width / 4, y);
    assert.notEqual(await ranges.nth(1).inputValue(), before);
    if (end !== "pointerup") {
      await preview.dispatchEvent(end, { pointerId: await page.evaluate(() => window.dragId) });
      assert.equal(await preview.getAttribute("data-dragging"), "false");
    }
    await page.mouse.up();
    assert.equal(await preview.getAttribute("data-dragging"), "false");
  }
}

async function catalog(page) {
  await page.goto(url + "component-catalog.html");
  const count = page.locator("#catalog-count");
  const initial = await count.innerText();
  const search = page.locator("#catalog-search");
  await search.fill("該当しない部品名");
  assert.match(await count.innerText(), /^0 \//);
  await search.clear();
  for (const id of ["category", "status"]) {
    const select = page.locator("#catalog-" + id);
    await select.selectOption({ index: 1 });
    assert.notEqual(await count.innerText(), initial);
    await select.selectOption("");
    assert.equal(await count.innerText(), initial);
  }
  await page.locator("#catalog-theme").selectOption("dark");
  assert.equal(await page.evaluate(async () => (await import("/src/store/catalog.ts")).catalogStore.get().theme), "dark");
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", error => { errors.push(error.message); console.error(error); });
    await attributes(page);
    await search(page);
    await settings(page);
    await wallpaper(page);
    await catalog(page);
    assert.deepEqual(errors, []);
    console.log(url, "events OK");
  } finally {
    await browser.close();
  }
})();
