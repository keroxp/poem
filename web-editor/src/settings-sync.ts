// Electron 版の設定ファイル永続化・初回移行・外部変更ライブ反映・検証ステータス書き出しを統合する。
import { builtinThemeIds } from "./theme.ts";
import type { BackgroundSettings } from "./background.ts";
import type { createBindings } from "./keybindings.ts";
import type { notationRules } from "./notation-config.ts";
import {
  parseKeybindingsFile, parseNotationRulesFile, parseSettingsFile, parseThemeFiles,
  serializeKeybindingsFile, serializeNotationRulesFile, serializeSettingsFile,
} from "./settings-codec.ts";
import type { ThemeSettings, ThemeSyncEvent } from "./theme-settings.ts";
import type { PoemDesktop, SettingsSnapshot, SettingsStatusPayload, SettingsThemeStatus } from "./types.ts";
import type { WallpaperSettings } from "./wallpaper.ts";

export interface SettingsSyncTargets {
  theme: ThemeSettings;
  background: BackgroundSettings;
  wallpaper: WallpaperSettings;
  bindings: ReturnType<typeof createBindings>;
  notation: typeof notationRules;
}

const okStatus = () => ({ ok: true, problems: [] as string[] });

function computeOverallOk(files: SettingsStatusPayload["files"]): boolean {
  if (!files["settings.json"].ok || !files["keybindings.json"].ok || !files["notation-rules.json"].ok) {
    return false;
  }
  return Object.values(files.themes).every(item => item.ok);
}

export function createSettingsSync(
  desktop: PoemDesktop,
  builtins: { ids: string[]; names: string[] } = { ids: builtinThemeIds, names: [] },
) {
  const settingsApi = desktop.settings;
  let targets: SettingsSyncTargets | null = null;
  let initialized = false;
  let queue: Promise<void> = Promise.resolve();
  let lastStatus: SettingsStatusPayload = {
    ok: true,
    files: {
      "settings.json": okStatus(),
      "keybindings.json": okStatus(),
      "notation-rules.json": okStatus(),
      themes: {},
    },
  };

  function writeStatus() {
    if (!settingsApi) return;
    lastStatus = { ok: computeOverallOk(lastStatus.files), files: lastStatus.files };
    void settingsApi("writeStatus", lastStatus).catch(error => console.error("Could not write settings status", error));
  }

  function combinedText(): string {
    return serializeSettingsFile({
      editor: targets!.theme.getState().settings,
      window: targets!.background.getState(),
      wallpaper: targets!.wallpaper.getState(),
    });
  }

  function saveCombinedSettings() {
    if (!settingsApi || !initialized || !targets) return;
    void settingsApi("saveFile", "settings", combinedText())
      .then(() => {
        lastStatus.files["settings.json"] = okStatus();
        writeStatus();
      })
      .catch(error => console.error("Could not save settings.json", error));
  }

  function handleThemeSync(event: ThemeSyncEvent) {
    if (!settingsApi || !initialized || !targets) return;
    if (event.kind === "settings") {
      saveCombinedSettings();
    } else if (event.kind === "saveTheme") {
      void settingsApi("saveTheme", event.id, event.source)
        .then(saved => {
          lastStatus.files.themes[saved.file] = { ok: true, id: saved.id, problems: [] };
          writeStatus();
        })
        .catch(error => console.error("Could not save theme file", error));
    } else if (event.kind === "deleteTheme") {
      void settingsApi("deleteTheme", event.id)
        .then(() => {
          for (const [file, status] of Object.entries(lastStatus.files.themes)) {
            if (status.id === event.id) delete lastStatus.files.themes[file];
          }
          writeStatus();
        })
        .catch(error => console.error("Could not delete theme file", error));
    }
  }

  async function applySnapshot(snapshot: SettingsSnapshot, migrate: boolean) {
    if (!settingsApi || !targets) return;
    const builtinIds = builtins.ids;
    const builtinNames = builtins.names;

    // 1. Themes
    let themeStatuses: Record<string, SettingsThemeStatus> = {};
    let loadedUserThemes = targets.theme.getState().userThemes;
    if (migrate && snapshot.themes.length === 0 && loadedUserThemes.length > 0) {
      for (const item of loadedUserThemes) {
        try {
          const saved = await settingsApi("saveTheme", item.id, item.source);
          themeStatuses[saved.file] = { ok: true, id: saved.id, problems: [] };
        } catch (error) {
          console.error("Could not migrate theme", item.id, error);
        }
      }
    } else {
      const parsed = parseThemeFiles(snapshot.themes, builtinNames);
      loadedUserThemes = parsed.userThemes;
      themeStatuses = parsed.statuses;
    }
    const validThemeIds = [...builtinIds, ...loadedUserThemes.map(t => t.id)];

    // 2. settings.json
    let settingsStatus = okStatus();
    if (migrate && !snapshot.settings.exists) {
      if (snapshot.themes.length > 0) targets.theme.applyExternal(null, loadedUserThemes);
      await settingsApi("saveFile", "settings", combinedText());
    } else if (snapshot.settings.exists && snapshot.settings.text !== null) {
      const parsed = parseSettingsFile(snapshot.settings.text, validThemeIds);
      settingsStatus = parsed.status;
      if (parsed.value) {
        targets.theme.applyExternal(parsed.value.editor, loadedUserThemes);
        targets.background.applyExternal(parsed.value.window);
        targets.wallpaper.applyExternal(parsed.value.wallpaper);
      } else {
        targets.theme.applyExternal(null, loadedUserThemes);
      }
    } else {
      targets.theme.applyExternal(null, loadedUserThemes);
    }

    // 3. keybindings.json
    let keybindingsStatus = okStatus();
    if (migrate && !snapshot.keybindings.exists) {
      await settingsApi("saveFile", "keybindings", serializeKeybindingsFile(targets.bindings.getOverrides()));
    } else if (snapshot.keybindings.exists && snapshot.keybindings.text !== null) {
      const parsed = parseKeybindingsFile(snapshot.keybindings.text);
      keybindingsStatus = parsed.status;
      if (parsed.value) targets.bindings.replaceExternal(parsed.value);
    }

    // 4. notation-rules.json
    let notationStatus = okStatus();
    if (migrate && !snapshot.notationRules.exists) {
      await settingsApi("saveFile", "notationRules", serializeNotationRulesFile(targets.notation.rules));
    } else if (snapshot.notationRules.exists && snapshot.notationRules.text !== null) {
      const parsed = parseNotationRulesFile(snapshot.notationRules.text);
      notationStatus = parsed.status;
      if (parsed.value) targets.notation.replaceExternal(parsed.value);
    }

    lastStatus = {
      ok: computeOverallOk({
        "settings.json": settingsStatus,
        "keybindings.json": keybindingsStatus,
        "notation-rules.json": notationStatus,
        themes: themeStatuses,
      }),
      files: {
        "settings.json": settingsStatus,
        "keybindings.json": keybindingsStatus,
        "notation-rules.json": notationStatus,
        themes: themeStatuses,
      },
    };
    writeStatus();
  }

  function attach(nextTargets: SettingsSyncTargets) {
    targets = nextTargets;
    if (!settingsApi) return;

    targets.bindings.onUserChange(() => {
      if (!initialized || !targets) return;
      void settingsApi("saveFile", "keybindings", serializeKeybindingsFile(targets.bindings.getOverrides()))
        .then(() => {
          lastStatus.files["keybindings.json"] = okStatus();
          writeStatus();
        })
        .catch(error => console.error("Could not save keybindings.json", error));
    });

    targets.notation.onUserChange(() => {
      if (!initialized || !targets) return;
      void settingsApi("saveFile", "notationRules", serializeNotationRulesFile(targets.notation.rules))
        .then(() => {
          lastStatus.files["notation-rules.json"] = okStatus();
          writeStatus();
        })
        .catch(error => console.error("Could not save notation-rules.json", error));
    });

    const enqueue = (task: () => Promise<void>) => {
      queue = queue.then(task).catch(error => console.error("Settings sync failed", error));
      return queue;
    };

    desktop.onSettingsChanged?.(snapshot => {
      void enqueue(() => applySnapshot(snapshot, false));
    });

    void enqueue(async () => {
      const snapshot = await settingsApi("load");
      await applySnapshot(snapshot, true);
      initialized = true;
    });
  }

  return {
    attach,
    onSettingsChange: saveCombinedSettings,
    onThemeSync: handleThemeSync,
  };
}
