// 設定ダイアログの本体（SettingsTabs スタンザ）を、初めて開くときに読み込んで載せる。
import { root } from "./poetic-root.ts";
import type { BackgroundSettings } from "./background.ts";
import type { createBindings } from "./keybindings.ts";
import type { ThemeSettings } from "./theme-settings.ts";
import type { WallpaperSettings } from "./wallpaper.ts";

export interface SettingsTabsOptions {
  theme: ThemeSettings;
  wallpaper: WallpaperSettings;
  background: BackgroundSettings;
  bindings: ReturnType<typeof createBindings>;
  selected(tab: string): void;
}

export async function mountSettingsTabs(element: HTMLElement, options: SettingsTabsOptions) {
  const { SettingsTabs } = await import("./stanza/SettingsTabs.tsx");
  root.mount(SettingsTabs, element, { props: options });
}
