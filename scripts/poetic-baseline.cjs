// 開発サーバーと playwright-core が必要。毎回空のブラウザーコンテキストで測る。
const { chromium } = require("playwright-core");
const { execFileSync } = require("node:child_process");
const assert = require("node:assert/strict");
require("node:fs").mkdirSync(".cache", { recursive: true });
const url = execFileSync("./scripts/run-web.sh", ["--url"], { encoding: "utf8" }).trim();
const p95 = values => values.sort((a, b) => a - b)[Math.ceil(values.length * .95) - 1].toFixed(1);

async function measure(browser) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(15000);
  page.on("pageerror", error => console.error(error));
  console.log(url, "Chromium", browser.version());
  await page.goto(url);
  await page.locator(".desktop-note-title", { hasText: "朝の散歩" }).click();
  await page.evaluate(async () => {
    const { activeEditor } = await import("/src/active-editor.ts");
    window.currentView = activeEditor;
  });
  await page.waitForFunction(() => window.currentView()?.state.doc.line(1).text === "朝の散歩");
  await page.screenshot({ path: ".cache/poetic-start.png" });
  await page.keyboard.press("Meta+f");
  await page.locator(".find-input").first().waitFor();
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => window.currentView().hasFocus);

  async function input(line) {
    const length = await page.evaluate(line => {
      const view = window.currentView();
      view.dispatch({ selection: { anchor: view.state.doc.line(line).to }, scrollIntoView: true });
      view.focus();
      return view.state.doc.length;
    }, line);
    await page.waitForTimeout(500);
    const times = [];
    for (let i = 0; i < 120; i++) {
      await page.evaluate(() => {
        window.elapsed = new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(new Error("入力イベントが届きません")), 3000);
          document.addEventListener("beforeinput", () => {
            clearTimeout(timeout);
            const start = performance.now();
            requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now() - start)));
          }, { once: true });
        });
      });
      await page.keyboard.press("a");
      times.push(await page.evaluate(() => window.elapsed));
    }
    assert.equal(await page.evaluate(() => window.currentView().state.doc.length), length + 120);
    console.log("input", line, p95(times), "ms");
  }
  await input(4);
  await page.locator(".desktop-note-title", { hasText: "10万行サンプル" }).click();
  await page.waitForFunction(() => window.currentView().state.doc.lines === 100000);
  await input(2);
  await input(50000);
  const { times, max } = await page.evaluate(async () => {
    const view = window.currentView();
    const times = [];
    let max = 0;
    let previous = await new Promise(requestAnimationFrame);
    for (let i = 0; i < 180; i++) {
      view.scrollDOM.scrollTop += 120;
      const now = await new Promise(requestAnimationFrame);
      times.push(now - previous);
      previous = now;
      max = Math.max(max, view.dom.querySelectorAll(".cm-line").length);
    }
    return { times, max };
  });
  console.log("scroll", p95(times), "ms, max lines", max);
  await input(99999);
  await page.locator(".editor-split-button").click();
  await page.waitForFunction(() => document.querySelectorAll(".cm-editor").length === 2 && window.currentView().hasFocus);
  await page.screenshot({ path: ".cache/poetic-split.png" });
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const probe = await browser.newPage();
    probe.on("pageerror", error => console.error(error));
    await probe.goto(new URL("test/panes.html", url).href);
    await probe.locator("pre").waitFor({ timeout: 15000 });
    console.log(await probe.locator("pre").innerText());
    await probe.goto(new URL("?desktop=off", url).href);
    await probe.locator(".cm-content").waitFor();
    await probe.goto(new URL("component-catalog.html", url).href);
    await probe.locator("#catalog-count").waitFor();
    await probe.close();
    if (!process.argv.includes("--probe-only")) await measure(browser);
  } finally {
    await browser.close();
  }
})();
