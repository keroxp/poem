// ./scripts/run-web.sh を起動し、poetic-baseline.cjs と同じ環境で実行する。
const { chromium } = require("playwright-core");
const { execFileSync } = require("node:child_process");
const assert = require("node:assert/strict");
const url = execFileSync("./scripts/run-web.sh", ["--url"], { encoding: "utf8" }).trim();

async function tabTitles(page) {
  await page.goto(url);
  await page.locator(".desktop-note-title", { hasText: "朝の散歩" }).click();
  const pane = page.locator(".editor-group.active");
  await pane.locator(".editor-split-button").click();
  await pane.locator(".editor-split-button").click();
  await pane.locator("[data-new-note]").click();
  await pane.locator(".desktop-tab-title", { hasText: "無題のメモ" }).waitFor();
  await pane.locator(".desktop-tab-close").first().click();
  // 右端の別文書のタブにフォーカスを置いたまま、左の文書を変更する。
  const result = await page.evaluate(async () => {
    const { activeEditor } = await import("/src/active-editor.ts");
    document.querySelector(".cm-content").focus();
    const view = activeEditor();
    const tabs = [...document.querySelectorAll(".desktop-tab-title")];
    const shared = tabs.filter(el => el.textContent === "朝の散歩");
    const other = tabs.at(-1);
    other.focus();
    return ["改題後\n本文", "\n最初の本文", "\n次の本文"].map(insert => {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert } });
      return [shared.map(el => el.textContent), other.textContent, tabs.every(el => el.isConnected), document.activeElement === other];
    });
  });
  assert.deepEqual(result, ["改題後", "最初の本文", "次の本文"].map(label => [[label, label], "無題のメモ", true, true]));
}

async function desktop(page) {
  await page.goto(url);
  const input = page.getByRole("textbox", { name: "名前", exact: true });
  const rename = async row => {
    await row.click({ button: "right" });
    await page.getByRole("menuitem", { name: "名前を変更…" }).click();
    await input.waitFor();
    assert(await input.evaluate(el => el === document.activeElement));
  };
  const row = page.locator('[data-note-id][aria-current="page"]');
  const id = await row.getAttribute("data-note-id");
  const note = page.locator(`[data-note-id="${id}"]`);
  // 行内のタイトルを押しても、クリック回数でプレビューと固定を区別する。
  const other = page.locator('[data-note-id]:not([aria-current="page"])').first();
  const otherId = await other.getAttribute("data-note-id");
  const label = page.locator(`[data-note-id="${otherId}"] .desktop-note-title`);
  const tab = page.locator('.desktop-tab[aria-selected="true"]');
  await label.click();
  assert.equal(await row.getAttribute("data-note-id"), otherId);
  assert.equal(await tab.getAttribute("data-preview"), "true");
  await label.dblclick();
  assert.equal(await tab.getAttribute("data-preview"), "false");
  await note.click();
  const title = await note.innerText();
  await rename(note);
  await input.fill("取消");
  await input.press("Escape");
  assert.equal(await note.innerText(), title);
  assert(await note.evaluate(el => el === document.activeElement && el.draggable));

  await page.evaluate(async () => {
    const { activeEditor } = await import("/src/active-editor.ts");
    const view = activeEditor();
    view.dispatch({ changes: { from: view.state.doc.length, insert: "追記" } });
  });
  await rename(note);
  const ime = await page.context().newCDPSession(page);
  await ime.send("Input.imeSetComposition", { text: "日本語", selectionStart: 0, selectionEnd: 3 });
  await input.evaluate(el => {
    window.editField = el;
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true }));
  });
  await page.getByText("保存済み", { exact: true }).waitFor();
  assert(await input.evaluate(el => el === window.editField && el === document.activeElement && el.value === "日本語"));
  await ime.send("Input.insertText", { text: "日本語" });
  await ime.detach();
  await input.press("Enter");
  await note.filter({ hasText: "日本語" }).waitFor();
  await page.waitForFunction(() => document.activeElement === document.querySelector('[data-note-id][aria-current="page"]'));

  const create = page.locator("[data-new-group]");
  await create.click();
  const first = page.locator('[data-group-row="新規グループ"]');
  await first.press("Enter");
  assert.equal(await first.getAttribute("aria-expanded"), "false");
  await rename(first);
  await input.click();
  assert.equal(await first.getAttribute("aria-expanded"), "false");
  await input.fill("日記");
  await input.press("Enter");
  const diary = page.locator('[data-group-row="日記"]');
  await diary.waitFor();
  assert(await diary.evaluate(el => el === document.activeElement));
  assert.equal(await diary.getAttribute("aria-expanded"), "false");
  await create.click();
  await note.hover();
  await page.mouse.down();
  await first.hover();
  await first.hover();
  await page.locator('[data-group="新規グループ"][data-drop-target]').waitFor();
  await page.mouse.up();
  await page.locator('[data-group="新規グループ"]').locator(note).waitFor();
  await note.focus();
  await note.dragTo(diary);
  await page.locator('[data-group="日記"]').locator(note).waitFor();
  assert(await note.evaluate(el => el === document.activeElement));
  assert.equal(await diary.getAttribute("aria-expanded"), "true");
  assert.equal(await page.locator("[data-drop-target]").count(), 0);
  await note.press("Delete");
  await note.waitFor({ state: "detached" });
  await page.keyboard.press("Meta+z");
  await page.locator('[data-group="日記"]').locator(note).waitFor();
  assert.equal(await row.getAttribute("data-note-id"), id);
  await page.keyboard.press("Meta+Shift+z");
  await note.waitFor({ state: "detached" });
  await page.keyboard.press("Meta+z");
  await note.waitFor();

  // 改名の保存に失敗しても、行と未保存のタイトルは残る。
  await page.evaluate(() => {
    window.failures = 0;
    const notes = window.poemDesktop.notes;
    window.poemDesktop.notes = async (...args) => {
      if (args[0] === "save") { window.failures++; throw new Error("test save error"); }
      return notes(...args);
    };
    window.retry = () => { window.poemDesktop.notes = notes; };
  });
  await rename(note);
  await input.fill("再試行");
  await input.press("Tab");
  await page.locator("#save-status", { hasText: "保存できませんでした" }).waitFor();
  await note.press("Backspace");
  await page.waitForFunction(() => window.failures >= 2);
  assert.equal(await note.innerText(), "再試行");
  await page.evaluate(() => window.retry());
  await note.press("Meta+s");
  await page.locator("#save-status", { hasText: "保存済み" }).waitFor();

  const color = () => note.evaluate(el => getComputedStyle(el).color);
  const before = await color();
  await page.locator("[data-open-settings]").click();
  await page.locator("#settings-tab-design").click();
  await page.locator(".theme-library select").selectOption("dark");
  await page.keyboard.press("Escape");
  assert.notEqual(await color(), before);
  await page.setViewportSize({ width: 320, height: 720 });
  await diary.press("Enter");
  await note.waitFor({ state: "hidden" });
  await diary.press("Enter");
  await note.waitFor();
  // 作成に失敗しても「＋」を押したグループが開き、次の新規メモの作成先になる。
  await first.press("Enter");
  await diary.focus();
  await page.evaluate(() => {
    const notes = window.poemDesktop.notes;
    window.poemDesktop.notes = async (...args) => {
      if (args[0] !== "create") return notes(...args);
      window.poemDesktop.notes = notes;
      throw new Error("test create error");
    };
  });
  await page.getByRole("button", { name: "「新規グループ」に新規メモ" }).click();
  await page.locator("#save-status", { hasText: "ファイルを操作できませんでした" }).waitFor();
  assert.equal(await first.getAttribute("aria-expanded"), "true");
  await page.locator("[data-new-note-list]").click();
  await page.locator('[data-group="新規グループ"] [aria-current="page"]').filter({ hasText: "無題のメモ" }).waitFor();
  await page.getByRole("button", { name: "「日記」に新規メモ" }).click();
  await page.locator('[data-group="日記"] [aria-current="page"]').filter({ hasText: "無題のメモ" }).waitFor();
}
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on("pageerror", error => { errors.push(error.message); console.error(error); });
    page.setDefaultTimeout(5000);
    await desktop(page);
    await tabTitles(await browser.newPage());
    await page.goto(url + "?desktop=off");
    await page.locator(".cm-content").waitFor();
    assert.equal(await page.locator(".desktop-library").count(), 0);
    await page.goto(url + "component-catalog.html");
    await page.locator("#list-tree").scrollIntoViewIfNeeded();
    const group = page.frameLocator("#list-tree iframe").locator(".desktop-group-row");
    await group.click();
    assert.equal(await group.getAttribute("aria-expanded"), "false");
    assert.deepEqual(errors, []);
    console.log(url, "library OK");
  } finally {
    await browser.close();
  }
})();
