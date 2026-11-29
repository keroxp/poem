import "./settings.css";
import { builtinThemes } from "./builtin-themes.js";
import {
  activeThemeId, addUserTheme, colorVariables, defaultSettings, groups, migrateLegacySettings, normalizedTypography,
  readSettings, readUserThemes, removeUserTheme, restoreUserTheme, selectTheme, themeCss, themeList, typography,
} from "./theme.js";

const settingsKey = "poem-editor-settings-v3";
const legacySettingsKey = "narrative-editor-settings-v2";
const olderSettingsKey = "narrative-editor-settings-v1";
const userThemesKey = "poem-editor-themes-v2";
const maxThemeSize = 256 * 1024;

function readJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

// 設定を読む。新しい設定がなければ、旧設定（配色プリセット方式）から移行する。旧設定は消さない。
function loadSettings(themeIds) {
  const saved = readJson(settingsKey) ?? readJson("narrative-editor-settings-v3");
  if (saved) return readSettings(saved, themeIds);
  let legacy = readJson(legacySettingsKey);
  if (!legacy) {
    legacy = readJson(olderSettingsKey);
    if (legacy?.wrapWidth === 700) legacy.wrapWidth = typography.wrapWidth.value;
  }
  return readSettings(migrateLegacySettings(legacy) ?? defaultSettings, themeIds);
}

function variable(key) {
  return "--editor-" + key.replace(/[A-Z]/g, letter => "-" + letter.toLowerCase());
}

let sampler;

function hex(cssColor, fallback) {
  if (/^#[0-9a-f]{6}$/i.test(cssColor)) return cssColor;
  if (!sampler) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    sampler = canvas.getContext("2d", { willReadFrequently: true });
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

export function installEditorSettings(view, desktop) {
  let userThemes = readUserThemes(readJson(userThemesKey) ?? readJson("narrative-editor-themes-v2"));
  let themes = themeList(builtinThemes, userThemes);
  let settings = loadSettings(themes.map(theme => theme.id));
  let lastRemoved = null;
  let nativeAppearance;

  const dialog = document.querySelector("#editor-settings");
  const root = document.documentElement;
  const scheme = matchMedia("(prefers-color-scheme: dark)");
  const themeStyle = document.head.appendChild(document.createElement("style"));
  themeStyle.id = "poem-theme";
  const controls = new Map();
  const autoDetect = dialog.querySelector("[data-auto-detect]");
  const themeSelects = dialog.querySelectorAll("[data-theme-setting]");
  const userList = dialog.querySelector("[data-user-themes]");
  const userEmpty = dialog.querySelector("[data-user-themes-empty]");
  const importInput = dialog.querySelector("[data-theme-file]");
  const themeStatus = dialog.querySelector("[data-theme-status]");
  const themeMessage = themeStatus.querySelector("[data-theme-message]");
  const undoButton = themeStatus.querySelector("[data-undo-theme]");
  const resetColors = dialog.querySelector("[data-reset-colors]");

  const currentTheme = () => {
    const id = activeThemeId(settings, scheme.matches);
    return themes.find(theme => theme.id === id) ?? themes[0];
  };
  const customizations = () => settings.colorCustomizations[currentTheme().id] ?? {};

  function save() {
    localStorage.setItem(settingsKey, JSON.stringify(settings));
  }

  function saveThemes() {
    localStorage.setItem(userThemesKey, JSON.stringify(userThemes));
    themes = themeList(builtinThemes, userThemes);
  }

  function apply() {
    const theme = currentTheme();
    themeStyle.textContent = themeCss(theme, customizations());
    for (const [key, field] of Object.entries(typography)) {
      const value = settings[key];
      root.style.setProperty(variable(key), field.type === "number" ? value + "px"
        : value ? JSON.stringify(value) + ", " + field.fallback : field.fallback);
    }
    const background = hex(getComputedStyle(root).getPropertyValue("--paper").trim(), "#faf9f6");
    const source = settings.autoDetectColorScheme ? "system" : theme.type;
    if (nativeAppearance?.source !== source || nativeAppearance.background !== background) {
      nativeAppearance = { source, background };
      desktop.setAppearance(source, background);
    }
    view.requestMeasure();
  }

  function showStatus(message, { failed = false, undo = false } = {}) {
    themeMessage.textContent = message;
    themeStatus.dataset.failed = failed;
    themeStatus.hidden = !message;
    undoButton.hidden = !undo;
  }

  function renderThemes() {
    autoDetect.checked = settings.autoDetectColorScheme;
    for (const row of dialog.querySelectorAll("[data-theme-row]")) {
      row.hidden = (row.dataset.themeRow === "auto") !== settings.autoDetectColorScheme;
    }
    for (const select of themeSelects) {
      const builtin = document.createElement("optgroup");
      builtin.label = "組み込み";
      const installed = document.createElement("optgroup");
      installed.label = "読み込んだテーマ";
      for (const theme of themes) {
        (theme.builtin ? builtin : installed).append(new Option(theme.name, theme.id));
      }
      select.replaceChildren(builtin, ...(installed.children.length ? [installed] : []));
      select.value = settings[select.dataset.themeSetting];
    }
    userList.replaceChildren(...themes.filter(theme => !theme.builtin).map(theme => {
      const item = document.createElement("li");
      const name = document.createElement("span");
      name.textContent = theme.name;
      name.title = theme.name;
      const type = document.createElement("small");
      type.textContent = theme.type === "dark" ? "ダーク" : "ライト";
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "削除";
      remove.setAttribute("aria-label", `「${theme.name}」を削除`);
      remove.addEventListener("click", () => deleteTheme(theme));
      item.append(name, type, remove);
      return item;
    }));
    userEmpty.hidden = userList.children.length > 0;
  }

  // 画面の値を設定に合わせる。色は選択中のテーマとカスタマイズから求めた値を表示する。
  function sync() {
    const style = getComputedStyle(root);
    const paper = hex(style.getPropertyValue("--paper").trim(), "#faf9f6");
    for (const [key, input] of controls) {
      if (typography[key]) {
        input.value = settings[key];
        continue;
      }
      const name = input.dataset.color;
      const value = customizations()[name] ?? style.getPropertyValue(colorVariables[name]).trim();
      input.value = value === "transparent" ? paper : hex(value, paper);
    }
    resetColors.disabled = !Object.keys(customizations()).length;
    renderThemes();
  }

  function commit(refresh = true) {
    save();
    apply();
    if (refresh) sync();
    else resetColors.disabled = !Object.keys(customizations()).length;
  }

  function setCustomization(name, value) {
    const id = currentTheme().id;
    settings = {
      ...settings,
      colorCustomizations: { ...settings.colorCustomizations, [id]: { ...settings.colorCustomizations[id], [name]: value } },
    };
  }

  for (const section of dialog.querySelectorAll("[data-settings-group]")) {
    for (const [key, field] of Object.entries(groups[section.dataset.settingsGroup])) {
      const label = document.createElement("label");
      label.textContent = field.label;
      const input = document.createElement("input");
      input.type = field.type;
      if (field.type === "number") {
        input.min = field.min;
        input.max = field.max;
        input.step = field.step;
      } else if (field.type === "text") {
        input.placeholder = field.placeholder;
        input.setAttribute("list", "editor-font-suggestions");
      } else {
        input.dataset.color = field.key;
      }
      input.dataset.setting = key;
      if (field.type === "color") {
        input.addEventListener("input", () => { setCustomization(field.key, input.value); commit(false); });
        input.addEventListener("change", sync);
      } else {
        input.addEventListener("change", () => {
          const value = field.type === "number" ? input.valueAsNumber : input.value;
          settings = { ...settings, [key]: normalizedTypography(key, value) };
          commit();
        });
      }
      label.append(input);
      section.insertBefore(label, section.querySelector("button"));
      controls.set(key, input);
    }
  }

  function clearStatus() {
    lastRemoved = null;
    showStatus("");
  }

  // 読み込んだ JSON は新しいテーマとして一覧に追加し、使うテーマに設定する。
  async function importTheme(file) {
    clearStatus();
    if (file.size > maxThemeSize) {
      showStatus("読み込めません: ファイルが大きすぎます（256KBまで）", { failed: true });
      return;
    }
    let added;
    try {
      added = addUserTheme(userThemes, themes.map(theme => theme.name), await file.text(),
        file.name.replace(/\.json$/i, ""), newThemeId());
    } catch (error) {
      const problems = error.problems ?? ["ファイルを読み取れません"];
      showStatus("読み込めません。\n" + problems.slice(0, 6).join("\n") +
        (problems.length > 6 ? `\n…ほか${problems.length - 6}件` : ""), { failed: true });
      return;
    }
    userThemes = added.userThemes;
    saveThemes();
    settings = selectTheme(settings, added.item.id, added.type);
    commit();
    showStatus(`「${added.item.name}」を追加しました`);
  }

  function deleteTheme(theme) {
    const result = removeUserTheme(userThemes, settings, theme.id, theme.type);
    if (!result) return;
    userThemes = result.userThemes;
    settings = result.settings;
    lastRemoved = result.removed;
    saveThemes();
    commit();
    showStatus(`「${theme.name}」を削除しました`, { undo: true });
  }

  undoButton.addEventListener("click", () => {
    if (!lastRemoved) return;
    const { name } = lastRemoved.item;
    ({ userThemes, settings } = restoreUserTheme(userThemes, settings, lastRemoved));
    lastRemoved = null;
    saveThemes();
    commit();
    showStatus(`「${name}」を元に戻しました`);
  });
  autoDetect.addEventListener("change", () => {
    clearStatus();
    settings = { ...settings, autoDetectColorScheme: autoDetect.checked };
    commit();
  });
  for (const select of themeSelects) {
    select.addEventListener("change", () => {
      clearStatus();
      settings = { ...settings, [select.dataset.themeSetting]: select.value };
      commit();
    });
  }
  dialog.querySelector("[data-import-theme]").addEventListener("click", () => importInput.click());
  importInput.addEventListener("change", async () => {
    const [file] = importInput.files;
    importInput.value = "";
    if (file) await importTheme(file);
  });
  resetColors.addEventListener("click", () => {
    settings = { ...settings, colorCustomizations: { ...settings.colorCustomizations } };
    delete settings.colorCustomizations[currentTheme().id];
    commit();
  });
  dialog.querySelector("[data-reset-metrics]").addEventListener("click", () => {
    const metrics = Object.entries(typography).filter(([, field]) => field.type === "number");
    settings = { ...settings, ...Object.fromEntries(metrics.map(([key, field]) => [key, field.value])) };
    commit();
  });
  dialog.querySelector("[data-close-settings]").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    lastRemoved = null;
    view.focus();
  });
  scheme.addEventListener("change", () => {
    if (!settings.autoDetectColorScheme) return;
    apply();
    if (dialog.open) sync();
  });
  apply();

  return {
    dialog,
    open() {
      if (dialog.open) return;
      showStatus("");
      sync();
      dialog.showModal();
    },
  };
}
