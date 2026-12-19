// 設定ダイアログ(SettingsDialog スタンザ)とその各タブへ静的に注入する操作・設定モデル。
import { createContext } from "poetic";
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
  /** SettingsDialog が接続時に自分の show() を登録する口。 */
  registerShow(show: () => void): void;
  /** ダイアログが閉じたあとの後始末(フォーカスの復帰など)。 */
  closed(): void;
}

export const settingsContext = createContext<SettingsTabsOptions>("settings");
