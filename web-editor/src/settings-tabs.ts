// 設定ダイアログ(SettingsDialog スタンザ)に渡す値の型。
import type { BackgroundSettings } from "./background.ts";
import type { createBindings } from "./keybindings.ts";
import type { ThemeSettings } from "./theme-settings.ts";
import type { PoemDesktop } from "./types.ts";
import type { WallpaperSettings } from "./wallpaper.ts";

export interface SettingsTabsOptions {
  theme: ThemeSettings;
  wallpaper: WallpaperSettings;
  background: BackgroundSettings;
  bindings: ReturnType<typeof createBindings>;
  desktop: PoemDesktop;
  selected(tab: string): void;
}
