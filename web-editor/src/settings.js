import "./settings.css";
import { builtinThemes } from "./builtin-themes.js";
import {
  addUserTheme, colorVariables, fontCss, groups, migrateLegacySettings, normalizedTypography,
  readSettings, readUserThemes, removeUserTheme, restoreUserTheme, shapeFields, themeCss, themeList, typography,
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

// OS 連動を使っていた設定は、移行時のテーマを固定して保存する。
function loadSettings(themeIds) {
  const current = readJson(settingsKey);
  const saved = current ?? readJson("narrative-editor-settings-v3");
  if (saved) {
    const prefersDark = saved.autoDetectColorScheme === true && matchMedia("(prefers-color-scheme: dark)").matches;
    const settings = readSettings(saved, themeIds, prefersDark);
    if (!current || Object.hasOwn(saved, "autoDetectColorScheme")) {
      localStorage.setItem(settingsKey, JSON.stringify(settings));
    }
    return settings;
  }
  let legacy = readJson(legacySettingsKey);
  if (!legacy) {
    legacy = readJson(olderSettingsKey);
    if (legacy?.wrapWidth === 700) legacy.wrapWidth = typography.wrapWidth.value;
  }
  const migrated = legacy && migrateLegacySettings(legacy, matchMedia("(prefers-color-scheme: dark)").matches);
  if (migrated) localStorage.setItem(settingsKey, JSON.stringify(migrated));
  return migrated || readSettings(null, themeIds);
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
  const themeStyle = document.head.appendChild(document.createElement("style"));
  themeStyle.id = "poem-theme";
  const controls = new Map();
  const themeSelect = dialog.querySelector("[data-theme-setting]");
  const userList = dialog.querySelector("[data-user-themes]");
  const userEmpty = dialog.querySelector("[data-user-themes-empty]");
  const importInput = dialog.querySelector("[data-theme-file]");
  const themeStatus = dialog.querySelector("[data-theme-status]");
  const themeMessage = themeStatus.querySelector("[data-theme-message]");
  const undoButton = themeStatus.querySelector("[data-undo-theme]");
  const resetColors = dialog.querySelector("[data-reset-colors]");
  const shapeGroup = dialog.querySelector("[data-theme-shape]");
  const resetShape = shapeGroup.querySelector("[data-reset-shape]");
  const shapeControls = new Map();

  const currentTheme = () => themes.find(theme => theme.id === settings.colorTheme) ?? themes[0];
  const customizations = () => settings.colorCustomizations[currentTheme().id] ?? {};
  const shapeCustomizations = () => settings.shapeCustomizations[currentTheme().id] ?? {};

  function syncResetButtons() {
    resetColors.disabled = !Object.keys(customizations()).length;
    resetShape.disabled = !Object.keys(shapeCustomizations()).length;
  }

  function save() {
    localStorage.setItem(settingsKey, JSON.stringify(settings));
  }

  function saveThemes() {
    localStorage.setItem(userThemesKey, JSON.stringify(userThemes));
    themes = themeList(builtinThemes, userThemes);
  }

  function apply() {
    const theme = currentTheme();
    themeStyle.textContent = themeCss(theme, customizations(), shapeCustomizations());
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

  function showStatus(message, { failed = false, undo = false } = {}) {
    themeMessage.textContent = message;
    themeStatus.dataset.failed = failed;
    themeStatus.hidden = !message;
    undoButton.hidden = !undo;
  }

  function renderThemes() {
    const builtin = document.createElement("optgroup");
    builtin.label = "組み込み";
    const installed = document.createElement("optgroup");
    installed.label = "読み込んだテーマ";
    for (const theme of themes) {
      (theme.builtin ? builtin : installed).append(new Option(theme.name, theme.id));
    }
    themeSelect.replaceChildren(builtin, ...(installed.children.length ? [installed] : []));
    themeSelect.value = settings.colorTheme;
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
    const theme = currentTheme();
    const style = getComputedStyle(root);
    const paper = hex(style.getPropertyValue("--paper").trim(), "#faf9f6");
    for (const [key, input] of controls) {
      if (typography[key]) {
        input.value = settings[key];
        if (input.type === "text") input.placeholder = theme.fonts[key]?.[0] ?? typography[key].placeholder;
        continue;
      }
      const name = input.dataset.color;
      const value = customizations()[name] ?? style.getPropertyValue(colorVariables[name]).trim();
      input.value = value === "transparent" ? paper : hex(value, paper);
    }
    const shape = { ...theme.shape, ...shapeCustomizations() };
    for (const [key, input] of shapeControls) {
      const themeRadius = key === "inlineCodeRadius" ? theme.decorations.inlineCode?.borderRadius : undefined;
      input.value = shape[key] ?? themeRadius ?? shapeFields[key].value;
    }
    syncResetButtons();
    renderThemes();
  }

  function commit(refresh = true) {
    save();
    apply();
    if (refresh) sync();
    else syncResetButtons();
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

  for (const [key, field] of Object.entries(shapeFields)) {
    const label = document.createElement("label");
    label.textContent = field.label;
    const input = document.createElement("input");
    input.type = "number";
    input.min = field.min;
    input.max = field.max;
    input.addEventListener("input", () => {
      if (!Number.isFinite(input.valueAsNumber)) return;
      const value = Math.max(field.min, Math.min(field.max, Math.round(input.valueAsNumber)));
      const id = currentTheme().id;
      settings.shapeCustomizations = {
        ...settings.shapeCustomizations, [id]: { ...shapeCustomizations(), [key]: value },
      };
      commit(false);
    });
    input.addEventListener("change", sync);
    label.append(input);
    shapeGroup.insertBefore(label, resetShape);
    shapeControls.set(key, input);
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
    settings = { ...settings, colorTheme: added.item.id };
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
  themeSelect.addEventListener("change", () => {
    clearStatus();
    settings = { ...settings, colorTheme: themeSelect.value };
    commit();
  });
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
  resetShape.addEventListener("click", () => {
    delete settings.shapeCustomizations[currentTheme().id];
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
