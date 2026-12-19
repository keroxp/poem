import "./settings.css";
import { dialogsStore, modalOpen } from "./store/dialogs.ts";
import { installWallpaper } from "./wallpaper.ts";
import { wallpaperLayerAccess, wallpaperLayerStore } from "./store/wallpaper-layer.ts";
import { installBackground } from "./background.ts";
import type { EditorView } from "@codemirror/view";
import type { createBindings } from "./keybindings.ts";
import type { PoemDesktop } from "./types.ts";
import { designStore } from "./store/design.ts";
import { windowStore } from "./store/window.ts";
import { settingsStore } from "./store/settings.ts";
import { root } from "./poetic-root.ts";
import { SettingsDialog } from "./stanza/SettingsDialog.tsx";
import { settingsContext } from "./settings-tabs.ts";
import { builtinThemes } from "./builtin-themes.ts";
import { createCliBridge, type CliLayoutTarget } from "./cli-bridge.ts";
import { notationRules } from "./notation-config.ts";
import { createThemeSettings } from "./theme-settings.ts";

const tabKey = "poem-settings-tab";
const tabNames = ["design", "window", "shortcuts", "proofreading", "integrations"];

export function installEditorSettings(view: Pick<EditorView, "focus" | "requestMeasure">, desktop: PoemDesktop, bindings: ReturnType<typeof createBindings>,
  { onBackdropChange = () => {}, layout }: { onBackdropChange?: (active: boolean) => void; layout?: CliLayoutTarget } = {}) {
  // 壁紙・背景・テーマの状態は起動直後から動かす。設定画面は、設定を初めて開くときに読み込んで載せる。
  let lastTab = "design";
  try {
    const saved = localStorage.getItem(tabKey);
    if (tabNames.includes(saved!)) lastTab = saved!;
  } catch { /* この起動中の選択を保持する。 */ }

  // 初期化中にも呼ばれるため、壁紙の準備ができるまでは何もしない。
  let ready = false;
  const notifyBackdrop = () => {
    if (!ready) return;
    onBackdropChange(wallpaper.visible);
  };
  const background = installBackground(windowStore.actions);
  const wallpaper = installWallpaper(windowStore.actions, desktop, { store: wallpaperLayerStore.actions, access: wallpaperLayerAccess }, notifyBackdrop);
  ready = true;
  notifyBackdrop();
  const theme = createThemeSettings(view, desktop, designStore);
  desktop.onCliRequest?.(createCliBridge({
    theme, background, wallpaper, bindings, notation: notationRules, layout, builtinThemes,
  }));

  // 設定ダイアログ(SettingsDialog スタンザ)。中身は初めて開くときに載る。
  let showDialog = () => {};
  root.mount(SettingsDialog, document.body, {
    context: [settingsContext.provide({
      theme, wallpaper, background, bindings, desktop,
      selected(tab) {
        lastTab = tab;
        try { localStorage.setItem(tabKey, tab); } catch { /* この起動中は保持する。 */ }
      },
      registerShow(show) { showDialog = show; },
      // 開いている間は、ほかのダイアログと同じくショートカットを止める。
      closed() {
        dialogsStore.actions.settings(false);
        view.focus();
      },
    })],
  });

  function toggleBackdrop() {
    if (wallpaper.loading) return;
    if (wallpaper.visible) {
      wallpaper.setEnabled(false);
    } else if (wallpaper.hasImage) {
      wallpaper.setEnabled(true);
    } else {
      open("window");
    }
  }
  function nextBackdrop() {
    if (wallpaper.loading || wallpaper.count < 2) return;
    void wallpaper.next().catch(console.error);
  }
  function prevBackdrop() {
    if (wallpaper.loading || wallpaper.count < 2) return;
    void wallpaper.prev().catch(console.error);
  }
  function selectBackdrop(id: string) {
    if (wallpaper.loading) return;
    void wallpaper.selectAndShow(id).catch(console.error);
  }
  function selectBackdropInSettings(id: string) {
    if (wallpaper.loading) return;
    void wallpaper.select(id).catch(console.error);
  }
  function removeBackdrop(id: string) {
    if (wallpaper.loading) return;
    void wallpaper.remove(id).catch(console.error);
  }
  function toggleSlideshow() {
    wallpaper.toggleSlideshow();
  }
  window.addEventListener("keydown", event => {
    if (event.isComposing || modalOpen()) return;
    const id = bindings.match(event);
    if (id !== "backdrop" && id !== "backdrop-next" && id !== "backdrop-prev") return;
    event.preventDefault();
    event.stopPropagation();
    if (id === "backdrop") toggleBackdrop();
    else if (id === "backdrop-next") nextBackdrop();
    else prevBackdrop();
  }, true);

  function open(tab = lastTab) {
    if (modalOpen()) return;
    theme.reset();
    settingsStore.actions.open(tab);
    dialogsStore.actions.settings(true);
    showDialog();
  }

  return {
    toggleBackdrop,
    nextBackdrop,
    prevBackdrop,
    selectBackdrop,
    selectBackdropInSettings,
    removeBackdrop,
    toggleSlideshow,
    backdropMenuContext: () => wallpaper.menuContext(),
    open: (tab?: string) => open(tabNames.includes(tab!) ? tab : undefined),
  };
}
