import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

test("設定画面を開く前の状態を保ち、設定・検索・メニュー・ステータスバー・アウトライン・校正結果・文書一覧を DOM なしで描ける", async () => {
  const server = await createServer({
    root: fileURLToPath(new URL("../", import.meta.url)),
    configFile: false,
    resolve: { tsconfigPaths: true },
    ssr: { noExternal: ["poetic"] },
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  try {
    const { windowStore } = await server.ssrLoadModule("/src/store/window.ts");
    windowStore.actions.sync({ enabled: true, previewSrc: "wallpaper.png" });
    windowStore.actions.sync({ transparency: 42 });
    const { checkView } = await server.ssrLoadModule("poetic/test");
    const { statusStore, cursorStatus } = await server.ssrLoadModule("/src/store/status.ts");
    statusStore.actions.sync({ message: "保存待ち", bottom: true });
    statusStore.actions.sync(cursorStatus(50000, 12, 100000, true));
    const status = statusStore.get();
    assert.equal(status.position, "50,000行・12列");
    assert.equal(status.lineCount, "全 100,000 行");
    assert.equal(status.outline, true);
    assert.equal(status.message, "保存待ち");
    assert.equal(status.bottom, true);
    statusStore.actions.sync({ message: "保存待ち" });
    assert.equal(statusStore.get(), status);
    for (const name of ["SettingsTabs", "DesignPanel", "WindowPanel", "ProofreadingPanel", "ShortcutsPanel", "IntegrationsPanel", "FindBar", "RadioMenu", "StatusBar", "OutlineList", "FindingsList", "LibraryList"]) {
      const module = await server.ssrLoadModule(`/src/stanza/${name}.tsx`);
      checkView(module[name]);
    }
    for (const name of ["App", "Workspace", "Dialogs", "SettingsDialog", "DevMenu", "WallpaperLayer"]) {
      const module = await server.ssrLoadModule(`/src/stanza/${name}.tsx`);
      checkView(module[name]);
    }
    const { SidePanels } = await server.ssrLoadModule("/src/stanza/Panels.tsx");
    for (const side of ["left", "right", "bottom"]) checkView(SidePanels[side]);
    const { tools } = await server.ssrLoadModule("/src/stanza/Tools.tsx");
    for (const name of ["library", "outline", "notation"]) checkView(tools[name]);
    // グループ間移動で、新しい行の登録後に移動元が破棄されても移動先を操作できる。
    const { createLibraryRows } = await server.ssrLoadModule("/src/stanza/LibraryList.tsx");
    const refs = createLibraryRows();
    const before = new AbortController(), after = new AbortController();
    let focused = "";
    refs.register("note", "a", { button: { focus() { focused = "before"; } } }, before.signal);
    refs.register("note", "a", { button: { focus() { focused = "after"; } } }, after.signal);
    before.abort();
    assert.equal(refs.focus("note", "a"), true);
    assert.equal(focused, "after");
    after.abort();
    assert.equal(refs.focus("note", "a"), false);
    const { libraryStore } = await server.ssrLoadModule("/src/store/library.ts");
    const library = libraryStore.actions;
    library.sync(["日記", "空"], new Set(["日記"]), [
      { id: "a", group: "日記", label: "同名" }, { id: "b", group: "", label: "同名" },
    ], "a");
    const diary = () => libraryStore.get().groups[0];
    assert.equal(diary().collapsed, true);
    assert.equal(diary().notes[0].current, "page");
    assert.equal(libraryStore.get().groups[1].notes.length, 0);
    library.collapse("日記", false);
    library.edit("note", "a", true);
    library.select("b");
    library.label("b", "変更");
    assert.equal(diary().collapsed, false);
    assert.equal(diary().notes[0].current, null);
    assert.equal(diary().notes[0].label, "同名");
    assert.equal(diary().notes[0].draggable, "false");
    assert.equal(libraryStore.get().notes[0].current, "page");
    assert.equal(libraryStore.get().notes[0].label, "変更");
    library.edit("note", "a", false);
    assert.equal(diary().notes[0].draggable, "true");
    library.mark("日記");
    assert.equal(diary().drop, "");
    const marked = libraryStore.get();
    library.mark("日記");
    assert.equal(libraryStore.get(), marked);
    library.mark("");
    assert.equal(diary().drop, null);
    assert.equal(libraryStore.get().drop, "");
    library.mark();
    assert.equal(libraryStore.get().drop, null);
    const { PaneToolbar, FormatButtons, BrowserActions } = await server.ssrLoadModule("/src/stanza/Toolbar.tsx");
    for (const component of [PaneToolbar, FormatButtons, BrowserActions]) checkView(component);
    const { createToolbarStore } = await server.ssrLoadModule("/src/store/toolbar.ts");
    const left = createToolbarStore(), right = createToolbarStore();
    left.actions.sync({ bold: true, heading: "見出し2" });
    left.actions.sync({ expanded: true });
    const current = left.get();
    assert.equal(current.bold, true);
    assert.equal(current.heading, "見出し2");
    assert.equal(current.expanded, true);
    left.actions.sync({ bold: true });
    assert.equal(left.get(), current);
    assert.equal(right.get().bold, false);
    assert.equal(right.get().heading, "本文");
    assert.equal(right.get().expanded, false);
    const { FindingsCount } = await server.ssrLoadModule("/src/stanza/FindingsList.tsx");
    checkView(FindingsCount);
    const { outlineStore } = await server.ssrLoadModule("/src/store/outline.ts");
    outlineStore.actions.sync([1, 2, 3].map(level => ({ text: "同名", level })), 0);
    const original = outlineStore.get().rows;
    outlineStore.actions.select(1);
    const selected = outlineStore.get().rows;
    assert.equal(selected[0].current, null);
    assert.equal(selected[1].current, "true");
    assert.equal(selected[1].level, 2);
    assert.equal(selected[2], original[2]);
    outlineStore.actions.select(1);
    assert.equal(outlineStore.get().rows, selected);
    const { findingsStore } = await server.ssrLoadModule("/src/store/findings.ts");
    const rows = [{ key: "0", index: 0, text: "子供 → 子ども", location: "2行", fixLabel: "修正" }];
    findingsStore.actions.show(rows, 1001, "1,001件の指摘");
    findingsStore.actions.checking();
    assert.deepEqual(findingsStore.get(), { rows, count: "1,001", message: "確認中…", moreHidden: false });
    findingsStore.actions.show([], 0, "指摘はありません");
    assert.deepEqual(findingsStore.get(), { rows: [], count: "", message: "指摘はありません", moreHidden: true });
    const { enabled, previewSrc, transparency } = windowStore.get();
    assert.deepEqual([enabled, previewSrc, transparency], [true, "wallpaper.png", 42]);
  } finally {
    await server.close();
  }
});
