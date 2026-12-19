// エディターの見た目の設定（テーマ・配色・形・文字組み）。保存と適用、テーマの読み込み・削除を受け持つ。
// 画面は DesignPanel スタンザが描くので、ここは DOM の入力欄を持たず、表示用の状態を panel へ流すだけにする。
import type { EditorView } from "@codemirror/view";
import type { designStore } from "./store/design.ts";
import { builtinThemes } from "./builtin-themes.ts";
import { designFields, themeListState } from "./design-view.ts";
import type { ColorCustomizations, ColorKey, FontKey, ListedTheme, NumberField, RemovedUserTheme, ShapeCustomizations, TextField } from "./theme.ts";
import type { PoemDesktop } from "./types.ts";
import {
  addUserTheme, colorVariables, fontCss, groups, normalizedTypography,
  readSettings, readUserThemes, removeUserTheme, resolveShape, restoreUserTheme, shapeFields, themeCss, themeList, typography,
} from "./theme.ts";

const settingsKey = "poem-editor-settings-v3";
const userThemesKey = "poem-editor-themes-v2";
const maxThemeSize = 256 * 1024;

function readJson(key: string): any {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

function variable(key: string) {
  return "--editor-" + key.replace(/[A-Z]/g, letter => "-" + letter.toLowerCase());
}

let sampler: OffscreenCanvasRenderingContext2D;

function hex(cssColor: string, fallback: string) {
  if (/^#[0-9a-f]{6}$/i.test(cssColor)) return cssColor;
  if (!sampler) {
    sampler = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true })!;
  }
  sampler.clearRect(0, 0, 1, 1);
  sampler.fillStyle = fallback;
  sampler.fillStyle = cssColor;
  sampler.fillRect(0, 0, 1, 1);
  return "#" + Array.from(sampler.getImageData(0, 0, 1, 1).data.slice(0, 3), channel =>
    channel.toString(16).padStart(2, "0")).join("");
}

function newThemeId() {
  return "user-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
}

export type ThemeSyncEvent =
  | { kind: "settings" }
  | { kind: "saveTheme"; id: string; source: string }
  | { kind: "deleteTheme"; id: string };

export function createThemeSettings(
  view: Pick<EditorView, "requestMeasure">,
  desktop: PoemDesktop,
  panel: typeof designStore,
  onSync?: (event: ThemeSyncEvent) => void,
) {
  let userThemes = readUserThemes(readJson(userThemesKey));
  let themes = themeList(builtinThemes, userThemes);
  let settings = readSettings(readJson(settingsKey), themes.map(theme => theme.id));
  let lastRemoved: RemovedUserTheme | null = null;
  let nativeAppearance: { source: string; background: string } | undefined;

  // テーマの CSS は、要素を作らず文書のスタイルシートとして持つ。
  const themeSheet = new CSSStyleSheet();
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, themeSheet];
  const root = document.documentElement;

  const currentTheme = () => themes.find(theme => theme.id === settings.colorTheme) ?? themes[0]!;
  const customizations = (): ColorCustomizations => settings.colorCustomizations[currentTheme().id] ?? {};
  const shapeCustomizations = (): ShapeCustomizations => settings.shapeCustomizations[currentTheme().id] ?? {};

  function save(notify = true) {
    localStorage.setItem(settingsKey, JSON.stringify(settings));
    if (notify) onSync?.({ kind: "settings" });
  }

  function saveThemes() {
    localStorage.setItem(userThemesKey, JSON.stringify(userThemes));
    themes = themeList(builtinThemes, userThemes);
  }

  function apply() {
    const theme = currentTheme();
    themeSheet.replaceSync(themeCss(theme, customizations(), shapeCustomizations()));
    for (const [key, field] of Object.entries(typography)) {
      const value = settings[key];
      root.style.setProperty(variable(key), field.type === "number" ? value + "px"
        : fontCss(theme, key, value));
    }
    const background = hex(getComputedStyle(root).getPropertyValue("--paper").trim(), "#faf9f6");
    const source = theme.type;
    if (nativeAppearance?.source !== source || nativeAppearance.background !== background) {
      nativeAppearance = { source, background };
      desktop.setAppearance(source, background);
    }
    view.requestMeasure();
  }

  function showStatus(message: string, { failed = false, undo = false } = {}) {
    panel.actions.sync({ status: message, failed, statusHidden: !message, undoHidden: !undo });
  }

  function syncResetButtons() {
    panel.actions.sync({
      resetColorsDisabled: !Object.keys(customizations()).length,
      resetShapeDisabled: !Object.keys(shapeCustomizations()).length,
    });
  }

  // 画面の値を設定に合わせる。色は選択中のテーマとカスタマイズから求めた値を表示する。
  function sync() {
    const theme = currentTheme();
    const style = getComputedStyle(root);
    const paper = hex(style.getPropertyValue("--paper").trim(), "#faf9f6");
    const values: Record<string, string> = {};
    const placeholders: Record<string, string> = {};
    for (const [key, field] of Object.entries(groups).flatMap(([, fields]) => Object.entries(fields))) {
      const spec = typography[key];
      if (spec) {
        values[key] = String(settings[key]);
        if (spec.type === "text") placeholders[key] = theme.fonts[key as FontKey]?.[0] ?? (spec as TextField).placeholder;
      } else if (field.type === "color") {
        const value = customizations()[field.key] ?? style.getPropertyValue(colorVariables[field.key]).trim();
        values[key] = value === "transparent" ? paper : hex(value, paper);
      }
    }
    const shapeOverrides = shapeCustomizations();
    const shape = resolveShape(theme, shapeOverrides);
    const shapeValues: Record<string, string> = {};
    for (const key of Object.keys(shapeFields)) {
      const themeRadius = key === "inlineCodeRadius" && shapeOverrides[key] === undefined && theme.shape[key] === undefined
        ? theme.decorations.inlineCode?.borderRadius : undefined;
      shapeValues[key] = String(themeRadius ?? shape[key]);
    }
    syncResetButtons();
    panel.actions.sync({
      ...designFields(placeholders), ...themeListState(themes),
      selected: settings.colorTheme, values, shapeValues, revision: panel.get().revision + 1,
    });
  }

  function commit(refresh = true) {
    save();
    apply();
    if (refresh) sync();
    else syncResetButtons();
  }

  function clearStatus() {
    lastRemoved = null;
    showStatus("");
  }

  // 読み込んだ JSON は新しいテーマとして一覧に追加し、使うテーマに設定する。
  async function importTheme(file: File) {
    clearStatus();
    if (file.size > maxThemeSize) {
      showStatus("読み込めません: ファイルが大きすぎます（256KBまで）", { failed: true });
      return;
    }
    let added: ReturnType<typeof addUserTheme>;
    try {
      added = addUserTheme(userThemes, themes.map(theme => theme.name), await file.text(),
        file.name.replace(/\.json$/i, ""), newThemeId());
    } catch (error) {
      const problems: string[] = (error as { problems?: string[] }).problems ?? ["ファイルを読み取れません"];
      showStatus("読み込めません。\n" + problems.slice(0, 6).join("\n") +
        (problems.length > 6 ? `\n…ほか${problems.length - 6}件` : ""), { failed: true });
      return;
    }
    userThemes = added.userThemes;
    saveThemes();
    onSync?.({ kind: "saveTheme", id: added.item.id, source: added.item.source });
    settings = { ...settings, colorTheme: added.item.id };
    commit();
    showStatus(`「${added.item.name}」を追加しました`);
  }

  function deleteTheme(theme: ListedTheme) {
    const result = removeUserTheme(userThemes, settings, theme.id, theme.type);
    if (!result) return;
    userThemes = result.userThemes;
    settings = result.settings;
    lastRemoved = result.removed;
    saveThemes();
    onSync?.({ kind: "deleteTheme", id: theme.id });
    commit();
    showStatus(`「${theme.name}」を削除しました`, { undo: true });
  }

  apply();

  return {
    apply,
    /** ダイアログを開くたびに、状態表示を消して値を合わせ直す。 */
    reset() {
      showStatus("");
      sync();
    },
    sync,
    clearStatus,
    selectTheme(id: string) {
      clearStatus();
      settings = { ...settings, colorTheme: id };
      commit();
    },
    setColor(name: ColorKey, value: string) {
      const id = currentTheme().id;
      settings = {
        ...settings,
        colorCustomizations: { ...settings.colorCustomizations, [id]: { ...settings.colorCustomizations[id], [name]: value } },
      };
      commit(false);
    },
    setShape(key: string, value: number) {
      const field = shapeFields[key]!;
      const id = currentTheme().id;
      settings.shapeCustomizations = {
        ...settings.shapeCustomizations,
        [id]: { ...shapeCustomizations(), [key]: Math.max(field.min, Math.min(field.max, Math.round(value))) },
      };
      commit(false);
    },
    setTypography(key: string, text: string, number: number) {
      const field = typography[key]!;
      settings = { ...settings, [key]: normalizedTypography(key, field.type === "number" ? number : text) };
      commit();
    },
    resetColors() {
      settings = { ...settings, colorCustomizations: { ...settings.colorCustomizations } };
      delete settings.colorCustomizations[currentTheme().id];
      commit();
    },
    resetShape() {
      delete settings.shapeCustomizations[currentTheme().id];
      commit();
    },
    resetMetrics() {
      const metrics = Object.entries(typography).filter(([, field]) => field.type === "number");
      settings = { ...settings, ...Object.fromEntries(metrics.map(([key, field]) => [key, (field as NumberField).value])) };
      commit();
    },
    importTheme,
    deleteTheme(id: string) {
      const theme = themes.find(item => item.id === id);
      if (theme) deleteTheme(theme);
    },
    undoDelete() {
      if (!lastRemoved) return;
      const restored = lastRemoved.item;
      ({ userThemes, settings } = restoreUserTheme(userThemes, settings, lastRemoved));
      lastRemoved = null;
      saveThemes();
      onSync?.({ kind: "saveTheme", id: restored.id, source: restored.source });
      commit();
      showStatus(`「${restored.name}」を元に戻しました`);
    },
    getState() {
      return { settings, userThemes };
    },
    applyExternal(nextSettings: typeof settings | null, nextUserThemes: typeof userThemes | null) {
      if (nextUserThemes !== null) {
        userThemes = nextUserThemes;
        saveThemes();
      }
      if (nextSettings !== null) {
        settings = readSettings(nextSettings, themes.map(theme => theme.id));
        save(false);
      } else if (nextUserThemes !== null) {
        settings = readSettings(settings, themes.map(theme => theme.id));
        save(false);
      }
      apply();
      sync();
    },
  };
}

export type ThemeSettings = ReturnType<typeof createThemeSettings>;
