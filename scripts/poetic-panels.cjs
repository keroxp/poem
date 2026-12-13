// ./scripts/run-web.sh を起動し、poetic-baseline.cjs と同じ環境で実行する。
const { chromium } = require("playwright-core");
const { execFileSync } = require("node:child_process");
const assert = require("node:assert/strict");
const url = execFileSync("./scripts/run-web.sh", ["--url"], { encoding: "utf8" }).trim();

async function check(page) {
  const errors = [];
  page.on("pageerror", error => { errors.push(error.message); console.error(error); });
  page.setDefaultTimeout(10000);
  await page.goto(url);
  const open = title => page.locator(".desktop-note-title", { hasText: title }).click();
  await open("朝の散歩");
  await page.locator('[data-side="right"]').click();
  await page.locator('[data-side="bottom"]').click();
  await page.evaluate(async () => {
    const { activeEditor } = await import("/src/active-editor.ts");
    const { replaceRows, plain } = await import("/src/note.ts");
    window.currentView = activeEditor;
    const view = activeEditor();
    replaceRows(view, 2, view.state.doc.lines + 1, [
      ...Array.from({ length: 1001 }, (_, i) => ({
        text: "見出し" + i, style: { kind: "heading", depth: 0, level: i % 3 + 1 },
      })),
      ...Array.from({ length: 601 }, () => ({ text: "子供", style: plain })),
    ]);
  });
  const headings = page.locator(".outline-list button");
  const findings = page.locator("#notation-findings .notation-jump");
  const more = page.locator("#notation-more");
  await headings.nth(999).waitFor();
  assert.equal(await headings.count(), 1000);
  assert.equal(await page.locator('.outline-list li[data-level="2"]').first().innerText(), "見出し1");
  await headings.nth(1).press("Enter");
  await page.waitForFunction(() => window.currentView().hasFocus &&
    document.querySelector(".outline-list [aria-current=true]")?.textContent === "見出し1");
  assert.equal(await page.evaluate(() => {
    const { doc, selection } = window.currentView().state;
    return doc.lineAt(selection.main.head).number;
  }), 3);
  // 見出しの再集計を待つ間も、押した行と同じ見出しへ移動できる。
  assert.equal(await page.evaluate(async () => {
    const { restyleRows, plain } = await import("/src/note.ts");
    const view = window.currentView();
    restyleRows(view, 2, 3, () => plain);
    document.querySelectorAll(".outline-list button")[2].click();
    return view.state.doc.lineAt(view.state.selection.main.head).text;
  }), "見出し2");
  await page.waitForFunction(() => document.querySelector(".outline-list button")?.textContent === "見出し1");
  assert.equal(await page.evaluate(() => {
    const view = window.currentView();
    const at = view.state.doc.line(2).from;
    view.dispatch({ changes: { from: at, insert: "追加行\n" } });
    document.querySelectorAll(".outline-list button")[2].click();
    const text = view.state.doc.lineAt(view.state.selection.main.head).text;
    view.dispatch({ changes: { from: at, to: at + "追加行\n".length } });
    return text;
  }), "見出し3");
  await page.waitForFunction(() => document.querySelector("#notation-status").textContent === "601件の指摘");
  await more.waitFor();
  assert.equal(await findings.count(), 100);
  assert.equal(await page.locator("#notation-count").textContent(), "601");
  const fixes = page.locator("#notation-findings .notation-fix");
  assert.equal(await fixes.first().getAttribute("aria-label"), "「子供」を「子ども」に修正");
  for (let i = 1; i <= 6; i++) {
    await more.press("Enter");
    assert(await findings.nth(i * 100).evaluate(el => el === document.activeElement));
  }
  assert(await more.isHidden());

  // タイマーが動く前に選択・修正する。改行が入った後も2番目の指摘にだけ効く。
  assert.deepEqual(await page.evaluate(() => {
    const view = window.currentView();
    view.dispatch({ changes: { from: view.state.doc.line(1003).from, insert: "追加\n" } });
    document.querySelectorAll("#notation-findings .notation-jump")[1].click();
    const { from, to } = view.state.selection.main;
    const line = view.state.doc.lineAt(from).number;
    const selected = view.state.sliceDoc(from, to);
    document.querySelectorAll("#notation-findings .notation-fix")[1].click();
    const focused = view.hasFocus;
    // 再検査で別の指摘がこの位置に来ても、修正ボタンのフォーカスを引き継がない。
    window.oldFix = document.querySelectorAll("#notation-findings .notation-fix")[1];
    window.oldFix.focus();
    return [line, selected, view.state.doc.line(1004).text, view.state.doc.line(1005).text, focused];
  }), [1005, "子供", "子供", "子ども", true]);
  await page.waitForFunction(() => document.querySelector("#notation-status").textContent === "600件の指摘");
  assert(await page.evaluate(() => !window.oldFix.isConnected));
  assert.equal(await findings.count(), 500);
  assert.equal(await findings.first().locator(".list-row-meta").textContent(), "1004行");
  // 押下中に先頭の指摘が消えても、同じ座標に来た次の指摘を修正しない。
  await fixes.first().scrollIntoViewIfNeeded();
  const box = await fixes.first().boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  assert(await fixes.first().evaluate(el => el === document.activeElement));
  await page.evaluate(() => {
    const view = window.currentView();
    const { from, to } = view.state.doc.line(1004);
    view.dispatch({ changes: { from, to, insert: "変更" } });
  });
  await page.waitForFunction(() => document.querySelector("#notation-status").textContent === "599件の指摘");
  await page.mouse.up();
  assert.equal(await page.evaluate(() => window.currentView().state.doc.line(1006).text), "子供");
  // ペインを増減しても校正ルールの購読が残らない。
  await page.evaluate(async () => {
    const { notationRules } = await import("/src/notation-config.ts");
    const subscribe = notationRules.subscribe;
    window.extraSubscriptions = 0;
    notationRules.subscribe = listener => {
      const stop = subscribe(listener);
      window.extraSubscriptions++;
      return () => { window.extraSubscriptions--; stop(); };
    };
  });
  for (let i = 0; i < 3; i++) {
    await page.locator(".editor-split-button").click();
    assert.equal(await page.evaluate(() => window.extraSubscriptions), 1);
    await page.locator(".desktop-tab-close").last().evaluate(el => el.click());
    assert.equal(await page.evaluate(() => window.extraSubscriptions), 0);
  }
  await page.locator(".editor-split-button").click();
  // 同一文書のペイン間移動、同じビューでのタブ変更、操作中のペインの閉鎖。
  const active = page.locator(".editor-group.active");
  const saved = page.locator("#save-status");
  // 指摘の総数は同じでも、左だけ「もっと見る」で一覧を広げてある。
  await page.waitForFunction(() => document.querySelector("#notation-count").textContent === "599");
  assert.equal(await findings.count(), 100);
  await page.locator(".cm-content").first().focus();
  assert.equal(await findings.count(), 500);
  await page.locator(".cm-content").last().focus();
  assert.equal(await findings.count(), 100);
  await page.locator("#save-status", { hasText: "保存済み" }).waitFor();
  await active.locator("[data-new-note]").click();
  await active.locator(".desktop-tab-title", { hasText: "無題のメモ" }).waitFor();
  assert.equal(await findings.count(), 0);
  assert.equal(await saved.textContent(), "");
  await page.waitForFunction(() => !document.querySelector(".outline-list button"));
  await active.locator(".desktop-tab-title", { hasText: "朝の散歩" }).click();
  await headings.nth(999).waitFor();
  assert.equal(await saved.textContent(), "保存済み");
  await page.waitForFunction(() => document.querySelector("#notation-count").textContent === "599");
  await active.locator(".desktop-tab-close").first().click();
  await active.locator(".desktop-tab-close").click();
  assert.equal(await saved.textContent(), "保存済み");
  assert.equal(await page.locator("#notation-count").textContent(), "599");
  await headings.nth(999).waitFor();
  await page.locator(".editor-split-button").click();
  await open("10万行サンプル");
  await page.waitForFunction(() => window.currentView().state.doc.lines === 100000);
  assert.equal(await findings.count(), 0);
  const views = page.locator(".cm-content");
  await views.first().focus();
  await page.waitForFunction(() => document.querySelector("#notation-count").textContent === "599");
  await headings.nth(999).waitFor();
  await views.nth(1).focus();
  await page.waitForFunction(() => document.querySelector("#notation-findings .list-row-meta")?.textContent === "6行");
  assert.equal(await findings.count(), 100);
  assert.equal(await headings.first().textContent(), "観察記録 1");
  const color = () => findings.first().evaluate(el => getComputedStyle(el).color);
  const before = await color();
  await page.locator("[data-open-settings]").click();
  await page.locator("#settings-tab-design").click();
  await page.locator(".theme-library select").selectOption("dark");
  await page.keyboard.press("Escape");
  assert.notEqual(await color(), before);
  await page.setViewportSize({ width: 320, height: 720 });
  await more.press("Enter");
  assert(await findings.nth(100).evaluate(el => el === document.activeElement));
  assert.deepEqual(errors, []);
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    await check(await browser.newPage({ viewport: { width: 1440, height: 900 } }));
    console.log(url, "アウトライン・校正結果 OK");
  } finally {
    await browser.close();
  }
})();
