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
import { SettingsDialog, settingsDialogHooks } from "./stanza/SettingsDialog.tsx";
import { builtinThemes } from "./builtin-themes.ts";
import { createThemeSettings } from "./theme-settings.ts";
import { notationRules } from "./notation-config.ts";
import { createSettingsSync } from "./settings-sync.ts";

const tabKey = "poem-settings-tab";
const tabNames = ["design", "window", "shortcuts", "proofreading"];

export function installEditorSettings(view: Pick<EditorView, "focus" | "requestMeasure">, desktop: PoemDesktop, bindings: ReturnType<typeof createBindings>,
  { onBackdropChange = () => {} }: { onBackdropChange?: (active: boolean) => void } = {}) {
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
  const sync = createSettingsSync(desktop, {
    ids: Object.keys(builtinThemes),
    names: Object.values(builtinThemes).map(t => t.name),
  });
  const background = installBackground(windowStore.actions, sync.onSettingsChange);
  const wallpaper = installWallpaper(windowStore.actions, desktop, { store: wallpaperLayerStore.actions, access: wallpaperLayerAccess }, notifyBackdrop, sync.onSettingsChange);
  ready = true;
  notifyBackdrop();
  const theme = createThemeSettings(view, desktop, designStore, sync.onThemeSync);
  sync.attach({ theme, background, wallpaper, bindings, notation: notationRules });

  // 設定ダイアログ(SettingsDialog スタンザ)。開閉は settingsDialogHooks で行い、中身は初めて開くときに載る。
  root.mount(SettingsDialog, document.body, { props: {
    theme, wallpaper, background, bindings,
    selected(tab) {
      lastTab = tab;
      try { localStorage.setItem(tabKey, tab); } catch { /* この起動中は保持する。 */ }
    },
  } });
  // 開いている間は、ほかのダイアログと同じくショートカットを止める。
  settingsDialogHooks.closed = () => {
    dialogsStore.actions.settings(false);
    view.focus();
  };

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
    settingsDialogHooks.show();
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
