import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

test("external-docs は dirty 判定・保存中追加入力のレース・閉じる確認を正しく扱う", async () => {
  const server = await createServer({
    root: fileURLToPath(new URL("../", import.meta.url)),
    configFile: false,
    resolve: { tsconfigPaths: true },
    ssr: { noExternal: ["poetic"] },
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  const origWindow = globalThis.window;
  const origDocument = globalThis.document;
  const origHTMLElement = (globalThis as any).HTMLElement;
  try {
    (globalThis as any).HTMLElement = class {};
    (globalThis as any).window = { addEventListener() {} };
    (globalThis as any).document = { activeElement: null, documentElement: { style: {}, dataset: {} } };

    const { installExternalDocs } = await server.ssrLoadModule("/src/external-docs.ts");
    // note.ts の ID が一致するよう、モデルも同じ SSR モジュールから作る。
    const { createModel } = await server.ssrLoadModule("/src/doc-sync.ts");
    const { statusStore } = await server.ssrLoadModule("/src/store/status.ts");
    const { dialogsStore } = await server.ssrLoadModule("/src/store/dialogs.ts");
    const { settleDialog } = await server.ssrLoadModule("/src/dialog.ts");

    const models = new Map<string, any>();
    let activeDoc = "empty";
    let refreshCount = 0;
    const activeListeners: (() => void)[] = [];
    const activeGroup = {
      id: "pane-1",
      get doc() { return activeDoc; },
      tabs: [] as string[],
      view: { focus() {} },
    };
    const workspace = {
      activeGroup: () => activeGroup,
      groups: () => [activeGroup],
      model: (id: string) => models.get(id),
      show(_group: any, id: string, initial?: any) {
        if (initial) models.set(id, createModel(initial.rows, initial.mode));
        if (!activeGroup.tabs.includes(id)) activeGroup.tabs.push(id);
        activeDoc = id;
        for (const fn of activeListeners) fn();
      },
      refreshTabs() { refreshCount++; },
      onActiveDocumentChange(fn: () => void) { activeListeners.push(fn); },
    };

    let releaseSave!: (res: any) => void;
    let savedText = "";
    const desktop = {
      platform: "darwin",
      setAppearance() {},
      showNoteMenu() {},
      onEditCommand() {},
      onFlushNotes() {},
      externalFiles(cmd: string, ...args: any[]) {
        if (cmd === "pick") return Promise.resolve([
          { id: "bad", name: "bad.poem", path: "/tmp/bad.poem", text: "<!-- poem 1\nmode:bad\n-->\n# 題\n" },
          { id: "ok", name: "ok.poem", path: "/tmp/ok.poem", text: "<!-- poem 1\nmode: prose\n-->\n# 題\n" },
        ]);
        if (cmd === "save") {
          savedText = args[1];
          return new Promise(resolve => { releaseSave = resolve; });
        }
        return Promise.resolve({ saved: true });
      },
    };

    const ext = installExternalDocs({ desktop: desktop as any, workspace: workspace as any });
    ext.openEntry({ id: "md:1", name: "note.md", path: "/tmp/note.md", text: "# 題\n\n本文\n" });
    assert.equal(ext.has("md:1"), true);
    assert.equal(ext.dirty("md:1"), false);

    // 編集すると dirty になり、元に戻すと dirty が解除される。
    const edited = models.get("md:1").update({ changes: { from: models.get("md:1").doc.length, insert: "追加" } }).state;
    models.set("md:1", edited);
    ext.changed("md:1", edited);
    assert.equal(ext.dirty("md:1"), true);
    assert.equal(statusStore.get().message, "未保存（⌘S で保存）");

    // 保存中にさらに追加入力された場合、保存完了後も dirty は true のまま維持される。
    const savePromise = ext.save("md:1");
    const editedMore = edited.update({ changes: { from: edited.doc.length, insert: "さらに" } }).state;
    models.set("md:1", editedMore);
    ext.changed("md:1", editedMore);
    releaseSave({ saved: true, name: "note.md", path: "/tmp/note.md" });
    assert.equal(await savePromise, true);
    assert.equal(savedText, "# 題\n\n本文追加\n");
    assert.equal(ext.dirty("md:1"), true, "保存完了前の追加入力が未保存として残る");
    assert.ok(refreshCount >= 1);

    // 未保存のまま canClose を呼ぶと 3 択ダイアログが開き、キャンセルで false を返す。
    const closePromise = ext.canClose("md:1");
    assert.equal(dialogsStore.get().items.length, 1);
    const dialogId = dialogsStore.get().items[0].id;
    settleDialog(dialogId, "cancel");
    assert.equal(await closePromise, false);

    // 「保存せずに閉じる」なら true を返す。
    const discardPromise = ext.canClose("md:1");
    settleDialog(dialogsStore.get().items[0].id, "secondary");
    assert.equal(await discardPromise, true);

    // 複数選択の途中で失敗しても、後続を開き、エラーの位置を残す。
    await ext.openPicker();
    assert.equal(ext.has("bad"), false);
    assert.equal(activeDoc, "ok");
    assert.equal(models.get("ok").doc.toString(), "題");
    assert.match(statusStore.get().message, /bad\.poem.*2行6桁目/);
  } finally {
    (globalThis as any).window = origWindow;
    (globalThis as any).document = origDocument;
    (globalThis as any).HTMLElement = origHTMLElement;
    await server.close();
  }
});
