// ./scripts/run-web.sh を起動し、poetic-baseline.cjs と同じ環境で実行する。
const { chromium } = require("playwright-core");
const { execFileSync } = require("node:child_process");
const assert = require("node:assert/strict");
const url = execFileSync("./scripts/run-web.sh", ["--url"], { encoding: "utf8" }).trim();

async function selectBody(page) {
  await page.evaluate(async () => {
    const { activeEditor } = await import("/src/active-editor.ts");
    const view = activeEditor();
    window.selectedView = view;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: "題名\n本文です" },
      selection: { anchor: 3, head: 5 } });
    view.focus();
  });
}

async function checkSelection(page) {
  await page.waitForFunction(() => window.selectedView.hasFocus);
  assert.equal(await page.evaluate(() => {
    const { doc, selection } = window.selectedView.state;
    return doc.sliceString(selection.main.from, selection.main.to);
  }), "本文");
}

async function desktop(page) {
  await page.addInitScript(() => {
    localStorage.setItem("poem-editor-keybindings-v1", JSON.stringify({ "format-bar": ["Ctrl-Shift-k"] }));
  });
  await page.goto(url);
  await page.locator(".desktop-note-title", { hasText: "朝の散歩" }).click();
  await selectBody(page);
  const bars = page.locator(".pane-toolbar");
  const bold = bars.first().getByRole("button", { name: "太字" });
  await page.locator(".editor-split-button").click();
  assert.equal(await page.locator(".toolbar").isVisible(), false);
  for (const visible of [false, true]) {
    await page.keyboard.press("Control+Shift+k");
    assert.equal(await bars.first().isVisible(), visible);
    assert.equal(await bars.last().isVisible(), visible);
  }
  await page.evaluate(async () => {
    const { activeEditor } = await import("/src/active-editor.ts");
    window.otherView = activeEditor();
    window.otherView.dispatch({ selection: { anchor: 0 } });
  });
  await bars.last().locator(".heading-menu:disabled").waitFor();
  await bold.click();
  await checkSelection(page);
  await bars.first().locator('[data-action="bold"][aria-pressed="true"]').waitFor();
  assert.equal(await bars.last().locator('[data-action="bold"]').getAttribute("aria-pressed"), "false");
  assert.equal(await page.evaluate(() => window.otherView.state.selection.main.head), 0);
  const heading = bars.first().locator(".heading-menu");
  await heading.press("Enter");
  await page.getByRole("menuitemradio", { name: "見出し2" }).waitFor();
  assert.equal(await heading.getAttribute("aria-expanded"), "true");
  await page.getByRole("menuitemradio", { name: "見出し2" }).click();
  await checkSelection(page);
  await bars.first().getByRole("button", { name: "段落の種類：見出し2" }).waitFor();
  assert.equal(await heading.getAttribute("aria-expanded"), "false");
  assert.equal(await bars.last().locator(".heading-menu-label").innerText(), "本文");
  await heading.click();
  await page.getByRole("menuitemradio", { checked: true }).waitFor();
  await page.keyboard.press("Escape");
  assert(await heading.evaluate(el => el === document.activeElement));
  const close = () => page.locator(".desktop-tab-close").last().evaluate(el => el.click());
  await close();
  // 新しいペインだけ外部の購読と同じ経路で監視し、stop による解除を数える。
  await page.evaluate(async () => {
    const { root } = await import("/src/poetic-root.ts");
    const mount = root.mount;
    window.subscriptions = 0;
    root.mount = (component, host, options) => {
      if (host.matches(".pane-toolbar")) {
        const state = options.props.state;
        options.props.state = { get: state.get, subscribe(listener) {
          const stop = state.subscribe(listener);
          window.subscriptions++;
          return () => { window.subscriptions--; stop(); };
        } };
      }
      return mount(component, host, options);
    };
  });
  for (let i = 0; i < 3; i++) {
    await page.locator(".editor-split-button").click();
    assert.equal(await page.evaluate(() => window.subscriptions), 1);
    await bars.last().locator(".heading-menu").click();
    await page.getByRole("menuitemradio", { checked: true }).waitFor();
    await close();
    assert.equal(await page.getByRole("menuitemradio").count(), 0);
    assert.equal(await page.evaluate(() => window.subscriptions), 0);
  }
  // 異なる文書を開いた右側から左のボタンを操作しても、右の文書には書き込まない。
  await selectBody(page);
  await page.locator(".editor-split-button").click();
  await page.locator(".desktop-note-title", { hasText: "10万行サンプル" }).click();
  await page.waitForFunction(async () => {
    const { activeEditor } = await import("/src/active-editor.ts");
    window.rightView = activeEditor();
    window.rightState = window.rightView.state;
    return window.rightState.doc.lines === 100000;
  });
  await bars.first().locator('[data-action="underline"]').click();
  await bars.first().locator('[data-action="underline"][aria-pressed="true"]').waitFor();
  await checkSelection(page);
  assert(await page.evaluate(async () => {
    const { note } = await import("/src/note.ts");
    const state = window.rightView.state;
    return state.doc === window.rightState.doc && state.field(note) === window.rightState.field(note)
      && state.selection.eq(window.rightState.selection);
  }));
  await close();
  await close();
  const color = () => bold.evaluate(el => getComputedStyle(el).color);
  const before = await color();
  await page.locator("[data-open-settings]").click();
  await page.locator("#settings-tab-design").click();
  await page.locator(".theme-library select").selectOption("dark");
  await page.keyboard.press("Escape");
  assert.notEqual(await color(), before);
  await page.setViewportSize({ width: 320, height: 720 });
  await selectBody(page);
  await bars.locator('[data-action="quote"]').click();
  await bars.locator('[data-action="quote"][aria-pressed="true"]').waitFor();
  const remaining = await page.locator(".desktop-tab-close").count();
  for (let i = 0; i < remaining; i++) await close();
  await page.locator('.editor-group[data-empty="true"]').waitFor();
  assert.equal(await bars.isVisible(), false);
}

async function web(page) {
  await page.goto(url + "?desktop=off");
  await page.locator(".cm-content").waitFor();
  await selectBody(page);
  const summary = page.locator(".browser-format summary");
  await summary.press("Enter");
  await page.locator('.browser-format [data-action="bold"]').click();
  await checkSelection(page);
  assert.equal(await page.locator("details[open]").count(), 0);
  await summary.click();
  await page.locator('.browser-format [data-action="bold"][aria-pressed="true"]').press("Escape");
  assert(await summary.evaluate(el => el === document.activeElement));
  await page.locator(".browser-outline summary").click();
  await page.locator(".wordmark").click();
  assert.equal(await page.locator("details[open]").count(), 0);
  await page.evaluate(() => {
    window.copies = [];
    navigator.clipboard.writeText = async text => { window.copies.push(text); };
  });
  const copy = page.locator(".copy-body summary");
  for (const kind of ["markdown", "scrapbox"]) {
    await copy.click();
    await page.locator('[data-copy="' + kind + '"]').press("Enter");
    assert.equal(await copy.innerText(), "コピーしました");
  }
  const [markdown, scrapbox] = await page.evaluate(() => window.copies);
  assert.match(markdown, /\*\*本文\*\*/);
  assert.match(scrapbox, /\[\* 本文\]/);
  await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw Error(); }; });
  await copy.click();
  await page.locator('[data-copy="markdown"]').click();
  assert.equal(await copy.innerText(), "コピーできませんでした");
  await copy.filter({ hasText: "本文をコピー" }).waitFor();
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on("pageerror", error => { errors.push(error.message); console.error(error); });
    page.setDefaultTimeout(5000);
    await desktop(page);
    await web(page);
    await page.goto(url + "component-catalog.html");
    for (const id of ["button-format", "bar-pane"]) {
      await page.locator("#" + id).scrollIntoViewIfNeeded();
      const bold = page.frameLocator("#" + id + " iframe").locator('[data-action="bold"]');
      const before = await bold.getAttribute("aria-pressed");
      await bold.click();
      assert.notEqual(await bold.getAttribute("aria-pressed"), before);
    }
    assert.deepEqual(errors, []);
    console.log(url, "toolbar OK");
  } finally {
    await browser.close();
  }
})();
