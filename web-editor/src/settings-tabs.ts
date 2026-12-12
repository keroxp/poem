// 設定ダイアログの本体（SettingsTabs スタンザ）を、初めて開くときに Poetic ごと読み込んで載せる。
import type { BackgroundSettings } from "./background.ts";
import type { DesignState } from "./design-view.ts";
import type { createBindings } from "./keybindings.ts";
import type { Bridge } from "./panel-bridge.ts";
import type { ThemeSettings } from "./theme-settings.ts";
import type { WallpaperSettings } from "./wallpaper.ts";
import type { WindowViewState } from "./window-view.ts";

export interface SettingsTabsOptions {
  theme: ThemeSettings;
  wallpaper: WallpaperSettings;
  background: BackgroundSettings;
  bindings: ReturnType<typeof createBindings>;
  design: Bridge<DesignState>;
  window: Bridge<WindowViewState>;
  tab: Bridge<{ tab: string; session: number }>;
  selected(tab: string): void;
}

export async function mountSettingsTabs(element: HTMLElement, options: SettingsTabsOptions) {
  const [{ root }, { SettingsTabs }, { settingsStore }, { designStore }, { windowStore }] = await Promise.all([
    import("./poetic-root.ts"), import("./stanza/SettingsTabs.tsx"), import("./store/settings.ts"),
    import("./store/design.ts"), import("./store/window.ts"),
  ]);
  root.mount(SettingsTabs, element, {
    props: {
      theme: options.theme, wallpaper: options.wallpaper, background: options.background,
      bindings: options.bindings, selected: options.selected,
    },
  });
  options.tab.attach({ sync: next => settingsStore.actions.set(next) });
  options.design.attach(designStore.actions);
  options.window.attach(windowStore.actions);
}
