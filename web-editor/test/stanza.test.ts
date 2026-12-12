import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

test("設定画面を開く前の状態を保ち、設定・検索・メニューのスタンザを DOM なしで描ける", async () => {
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
    for (const name of ["SettingsTabs", "DesignPanel", "WindowPanel", "ProofreadingPanel", "ShortcutsPanel", "FindBar", "RadioMenu"]) {
      const module = await server.ssrLoadModule(`/src/stanza/${name}.tsx`);
      checkView(module[name]);
    }
    const { enabled, previewSrc, transparency } = windowStore.get();
    assert.deepEqual([enabled, previewSrc, transparency], [true, "wallpaper.png", 42]);
  } finally {
    await server.close();
  }
});
