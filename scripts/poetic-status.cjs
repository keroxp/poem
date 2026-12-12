// ./scripts/run-web.sh を起動し、poetic-baseline.cjs と同じ環境で実行する。
const { chromium } = require("playwright-core");
const { execFileSync } = require("node:child_process");
const assert = require("node:assert/strict");
const url = execFileSync("./scripts/run-web.sh", ["--url"], { encoding: "utf8" }).trim();

async function checkStatus(page) {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.setDefaultTimeout(10000);
  await page.goto(url);
  const open = title => page.locator(".desktop-note-title").filter({ hasText: title }).click();
  const message = text => page.waitForFunction(expected =>
    document.querySelector("#save-status").textContent === expected, text);
  const bottom = page.locator('[data-side="bottom"]');
  const outline = page.locator("[data-toggle-outline]");
  const backdrop = page.locator("[data-toggle-backdrop]");
  const pressed = button => button.getAttribute("aria-pressed");
  const views = page.locator(".cm-content");

  await open("朝の散歩");
  await page.keyboard.press("ControlOrMeta+s");
  await message("保存済み");
  await bottom.click();
  assert.equal(await pressed(bottom), "true");
  await page.keyboard.press("ControlOrMeta+j");
  assert.equal(await pressed(bottom), "false");
  await backdrop.click({ modifiers: ["Alt"] });
  await page.locator("#editor-settings[open] #settings-panel-window:not([hidden])").waitFor();
  await page.keyboard.press("Escape");
  await backdrop.click({ button: "right" });
  await page.locator(".dev-note-menu").waitFor();
  await views.click();
  const initial = await pressed(outline);
  await outline.click();
  assert.notEqual(await pressed(outline), initial);
  assert(await views.evaluate(el => el === document.activeElement));
  await page.keyboard.press("ControlOrMeta+p");
  assert.equal(await pressed(outline), initial);
  await message("保存済み");

  const delaySave = index => page.evaluate(index => {
    const notes = window.poemDesktop.notes;
    let saves = 0;
    window.releaseSave = null;
    window.poemDesktop.notes = async (...args) => {
      if (args[0] === "save" && ++saves === index) {
        window.poemDesktop.notes = notes;
        await new Promise(resolve => { window.releaseSave = resolve; });
      }
      return notes(...args);
    };
  }, index);

  // 右の保存処理だけを止め、完了前に左の文書へ戻る。
  await page.locator(".editor-split-button").click();
  await open("10万行サンプル");
  await message("");
  assert.equal(await page.locator("#line-count").innerText(), "全 100,000 行");
  await delaySave(1);
  await views.nth(1).focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("a");
  await message("保存待ち");
  await page.waitForFunction(() => !!window.releaseSave);
  await views.first().focus();
  await message("保存済み");
  assert.equal(await page.locator("#line-count").innerText(), "全 24 行");
  await page.evaluate(() => window.releaseSave());
  await views.nth(1).focus();
  await message("保存済み");
  const left = views.first();
  await left.evaluate(el => {
    window.leftChanges = 0;
    window.leftObserver = new MutationObserver(records => { window.leftChanges += records.length; });
    window.leftObserver.observe(el, { childList: true, characterData: true, subtree: true });
  });
  const before = await page.locator("#position").innerText();
  await page.keyboard.press("ArrowDown");
  await page.waitForFunction(before => document.querySelector("#position").textContent !== before, before);
  assert.equal(await page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    window.leftObserver.disconnect();
    return window.leftChanges;
  }), 0);

  // 左、右の順に保存する。右の応答が届く前に左が保存済みになる。
  await delaySave(2);
  await left.focus();
  await page.keyboard.press("a");
  await views.nth(1).focus();
  await page.keyboard.press("b");
  await left.focus();
  await page.keyboard.press("ControlOrMeta+s");
  await page.waitForFunction(() => !!window.releaseSave);
  await message("保存済み");
  await views.nth(1).focus();
  await message("保存待ち");
  await page.evaluate(() => window.releaseSave());
  await message("保存済み");

  // 右の失敗・競合の後、左の保存中に追加入力しても、全件処理後には通知が残る。
  for (const result of ["failure", "conflict"]) {
    // 右の応答は下のモックが返すので、実際に notes に届く最初の保存は左。
    await delaySave(1);
    await page.evaluate(result => {
      const notes = window.poemDesktop.notes;
      window.poemDesktop.notes = async (...args) => {
        if (args[0] !== "save") return notes(...args);
        window.poemDesktop.notes = notes;
        if (result === "failure") throw new Error("保存失敗のテスト");
        return { conflict: true };
      };
    }, result);
    await page.keyboard.press("c");
    await left.focus();
    await page.keyboard.press("d");
    await page.keyboard.press("ControlOrMeta+s");
    await page.waitForFunction(() => !!window.releaseSave);
    await page.keyboard.press("e");
    await page.evaluate(() => window.releaseSave());
    const expected = result === "failure" ? "保存できませんでした" : "別のファイル(競合)に保存しました";
    await page.waitForFunction(text => document.querySelector("#save-status").textContent.includes(text), expected);
    await views.nth(1).focus();
    assert((await page.locator("#save-status").innerText()).includes(expected));
    await page.keyboard.press("ControlOrMeta+s");
    await message("保存済み");
  }

  await page.goto(new URL("?desktop=off", url).href);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.locator(".status").waitFor();
  assert.equal(await page.locator(".status button:visible").count(), 0);
  await views.focus();
  await page.keyboard.press("a");
  assert.equal(await page.locator("#position").innerText(), "1行・2列");
  assert(await page.locator(".status").evaluate(el => el.scrollWidth <= el.clientWidth));

  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(new URL("component-catalog.html", url).href);
  await page.locator("#catalog-search").fill("bar-status");
  const sample = page.frameLocator("#bar-status iframe").locator("[data-toggle-outline]");
  await sample.click();
  assert.equal(await pressed(sample), "true");
  assert.deepEqual(errors, []);
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    await checkStatus(await browser.newPage());
  } finally {
    await browser.close();
  }
})();
