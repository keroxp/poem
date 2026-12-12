import "./settings.css";
import { bindDialog } from "./dialog.ts";
import { installWallpaper } from "./wallpaper.ts";
import { installBackground } from "./background.ts";
import type { EditorView } from "@codemirror/view";
import { $ } from "./dom.ts";
import { initialDesignState, themeListState } from "./design-view.ts";
import type { createBindings } from "./keybindings.ts";
import type { PoemDesktop } from "./types.ts";
import { formatKey } from "./keybindings.ts";
import { builtinThemes } from "./builtin-themes.ts";
import { createBridge } from "./panel-bridge.ts";
import { mountSettingsTabs } from "./settings-tabs.ts";
import { createThemeSettings } from "./theme-settings.ts";
import { themeList } from "./theme.ts";
import { initialWindowState } from "./window-view.ts";

const tabKey = "poem-settings-tab";
const tabNames = ["design", "window", "shortcuts", "proofreading"];

export function installEditorSettings(view: Pick<EditorView, "focus" | "requestMeasure">, desktop: PoemDesktop, bindings: ReturnType<typeof createBindings>,
  { onBackdropChange = () => {} }: { onBackdropChange?: (active: boolean) => void } = {}) {
  const dialog = $<HTMLDialogElement>("#editor-settings");
  // 壁紙・背景・テーマの状態は起動直後から動かす。画面（Poetic）は、設定を初めて開くときに読み込んで載せる。
  const windowBridge = createBridge(initialWindowState);
  const designBridge = createBridge({ ...initialDesignState(), ...themeListState(themeList(builtinThemes, [])) });
  let lastTab = "design";
  try {
    const saved = localStorage.getItem(tabKey);
    if (tabNames.includes(saved!)) lastTab = saved!;
  } catch { /* この起動中の選択を保持する。 */ }
  const tabBridge = createBridge({ tab: lastTab, session: 0 });

  // 下部バーのボタンで壁紙を切り替える。壁紙がなければ設定のウィンドウタブを開く。
  const backdropButton = document.querySelector<HTMLButtonElement>("[data-toggle-backdrop]");
  // 初期化中にも呼ばれるため、壁紙の準備ができるまでは何もしない。
  let ready = false;
  const syncBackdropButton = () => {
    if (!ready) return;
    const active = wallpaper.visible;
    onBackdropChange(active);
    if (!backdropButton) return;
    backdropButton.hidden = false;
    backdropButton.setAttribute("aria-pressed", String(active));
  };
  const background = installBackground(windowBridge);
  const wallpaper = installWallpaper(windowBridge, desktop, syncBackdropButton);
  ready = true;
  syncBackdropButton();
  const theme = createThemeSettings(view, desktop, designBridge);

  let mounted: Promise<void> | undefined;
  const mountTabs = () => mounted ??= mountSettingsTabs($("[data-settings-body]", dialog), {
    theme, wallpaper, background, bindings, design: designBridge, window: windowBridge, tab: tabBridge,
    selected(tab) {
      lastTab = tab;
      try { localStorage.setItem(tabKey, tab); } catch { /* この起動中は保持する。 */ }
    },
  }).catch(error => {
    mounted = undefined;
    throw error;
  });

  $("[data-close-settings]", dialog).addEventListener("click", () => dialog.close());
  // ダイアログは余白なしなので、target がダイアログ自身のクリックは backdrop へのクリックになる。
  // 中で押して外で離すドラッグ(テキスト選択など)で閉じないよう、押した位置も backdrop のときだけ閉じる。
  let pressedBackdrop = false;
  // 枠線(border)の上も target はダイアログ自身になるので、ダイアログの外側の座標かどうかも見る。
  const outside = (event: MouseEvent) => {
    const box = dialog.getBoundingClientRect();
    return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
  };
  dialog.addEventListener("pointerdown", event => { pressedBackdrop = event.target === dialog && outside(event); });
  dialog.addEventListener("click", event => {
    if (event.target === dialog && pressedBackdrop && outside(event)) dialog.close();
    pressedBackdrop = false;
  });
  const settingsSurface = bindDialog(dialog, { initialFocus: () => $("[data-close-settings]", dialog), restoreFocus: () => view.focus() });

  backdropButton?.addEventListener("contextmenu", event => {
    event.preventDefault();
    if (desktop.showBackdropMenu) desktop.showBackdropMenu();
    else open("window");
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
  // Option(Alt)を押しながらのクリックは、切り替えずに設定のウィンドウタブを開く。
  backdropButton?.addEventListener("click", event => {
    if (event.altKey) open("window");
    else toggleBackdrop();
  });
  if (backdropButton) {
    const updateBackdropTitle = () => {
      const label = backdropButton.getAttribute("aria-label")!;
      const key = bindings.keys("backdrop")[0];
      backdropButton.title = key ? `${label}（${formatKey(key)}）` : label;
    };
    updateBackdropTitle();
    bindings.subscribe(updateBackdropTitle);
    window.addEventListener("keydown", event => {
      if (event.isComposing || document.querySelector("dialog[open]")) return;
      if (bindings.match(event) !== "backdrop") return;
      event.preventDefault();
      event.stopPropagation();
      toggleBackdrop();
    }, true);
  }

  function open(tab = lastTab) {
    if (dialog.open) return;
    theme.reset();
    tabBridge.sync({ tab, session: tabBridge.state.session + 1 });
    // 初回は Poetic の読み込みを待ってから開く。中身のない枠を見せない。
    mountTabs().then(() => settingsSurface.show()).catch(console.error);
  }

  return {
    dialog,
    toggleBackdrop,
    open: (tab?: string) => open(tabNames.includes(tab!) ? tab : undefined),
  };
}
