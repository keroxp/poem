import "./settings.css";
import { bindDialog } from "./dialog.ts";
import { confirmDialog } from "./confirm-dialog.ts";
import { iconNode, type IconName } from "./icons.ts";
import { installWallpaper } from "./wallpaper.ts";
import { installBackground } from "./background.ts";
import type { EditorView } from "@codemirror/view";
import { $, $$ } from "./dom.ts";
import type { createBindings } from "./keybindings.ts";
import type { ColorCustomizations, ColorKey, FontKey, ListedTheme, NumberField, RemovedUserTheme, Settings, ShapeCustomizations, TextField } from "./theme.ts";
import type { PoemDesktop } from "./types.ts";
import { assignable, commands, formatKey, keyParts, groupNames, recordedKey, reservedKey } from "./keybindings.ts";
import { notationRules, builtinRules } from "./notation-config.ts";
import { addRules, maxCustomRules, parseRules, removeCustomRule, ruleProblem, setBuiltinEnabled } from "./notation-rules.ts";
import { builtinThemes } from "./builtin-themes.ts";
import {
  addUserTheme, colorVariables, fontCss, groups, normalizedTypography,
  readSettings, readUserThemes, removeUserTheme, resolveShape, restoreUserTheme, shapeFields, themeCss, themeList, typography,
} from "./theme.ts";

const keySymbols: Record<string, { icon: IconName; name: string }> = {
  "⌘": { icon: "keyCommand", name: "Command" }, "⌥": { icon: "keyOption", name: "Option" },
  "⇧": { icon: "keyShift", name: "Shift" }, "⌃": { icon: "keyCtrl", name: "Control" },
  "↑": { icon: "keyArrowUp", name: "上" }, "↓": { icon: "keyArrowDown", name: "下" },
  "←": { icon: "keyArrowLeft", name: "左" }, "→": { icon: "keyArrowRight", name: "右" },
  "⇥": { icon: "keyTab", name: "Tab" }, "⏎": { icon: "keyEnter", name: "Enter" },
  "⌫": { icon: "keyBackspace", name: "Backspace" }, "⌦": { icon: "keyDelete", name: "Delete" },
};

const settingsKey = "poem-editor-settings-v3";
const userThemesKey = "poem-editor-themes-v2";
const maxThemeSize = 256 * 1024;
const maxRuleFileSize = 256 * 1024;
const ruleListLimit = 200;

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

let sampler: CanvasRenderingContext2D;

function hex(cssColor: string, fallback: string) {
  if (/^#[0-9a-f]{6}$/i.test(cssColor)) return cssColor;
  if (!sampler) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    sampler = canvas.getContext("2d", { willReadFrequently: true })!;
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

export function installEditorSettings(view: Pick<EditorView, "focus" | "requestMeasure">, desktop: PoemDesktop, bindings: ReturnType<typeof createBindings>,
  { onBackdropChange = () => {} }: { onBackdropChange?: (active: boolean) => void } = {}) {
  let userThemes = readUserThemes(readJson(userThemesKey));
  let themes = themeList(builtinThemes, userThemes);
  let settings = readSettings(readJson(settingsKey), themes.map(theme => theme.id));
  let lastRemoved: RemovedUserTheme | null = null;
  let nativeAppearance: { source: string; background: string } | undefined;

  const dialog = $<HTMLDialogElement>("#editor-settings");
  const root = document.documentElement;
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
  installBackground(dialog);
  const wallpaper = installWallpaper(dialog, desktop, syncBackdropButton);
  ready = true;
  syncBackdropButton();
  const themeStyle = document.head.appendChild(document.createElement("style"));
  themeStyle.id = "poem-theme";
  const controls = new Map<string, HTMLInputElement>();
  const themeSelect = $<HTMLSelectElement>("[data-theme-setting]", dialog);
  const userList = $("[data-user-themes]", dialog);
  const userEmpty = $("[data-user-themes-empty]", dialog);
  const importInput = $<HTMLInputElement>("[data-theme-file]", dialog);
  const themeStatus = $("[data-theme-status]", dialog);
  const themeMessage = $("[data-theme-message]", themeStatus);
  const undoButton = $("[data-undo-theme]", themeStatus);
  const resetColors = $<HTMLButtonElement>("[data-reset-colors]", dialog);
  const shapeGroup = $("[data-theme-shape]", dialog);
  const resetShape = $<HTMLButtonElement>("[data-reset-shape]", shapeGroup);
  const shapeControls = new Map<string, HTMLInputElement>();

  const currentTheme = () => themes.find(theme => theme.id === settings.colorTheme) ?? themes[0]!;
  const customizations = (): ColorCustomizations => settings.colorCustomizations[currentTheme().id] ?? {};
  const shapeCustomizations = (): ShapeCustomizations => settings.shapeCustomizations[currentTheme().id] ?? {};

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

  function showStatus(message: string, { failed = false, undo = false } = {}) {
    themeMessage.textContent = message;
    themeStatus.dataset.failed = String(failed);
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
      const spec = typography[key];
      if (spec) {
        input.value = settings[key];
        if (input.type === "text") input.placeholder = theme.fonts[key as FontKey]?.[0] ?? (spec as TextField).placeholder;
        continue;
      }
      const name = input.dataset.color as ColorKey;
      const value = customizations()[name] ?? style.getPropertyValue(colorVariables[name]).trim();
      input.value = value === "transparent" ? paper : hex(value, paper);
    }
    const shapeOverrides = shapeCustomizations();
    const shape = resolveShape(theme, shapeOverrides);
    for (const [key, input] of shapeControls) {
      const themeRadius = key === "inlineCodeRadius" && shapeOverrides[key] === undefined && theme.shape[key] === undefined
        ? theme.decorations.inlineCode?.borderRadius : undefined;
      input.value = String(themeRadius ?? shape[key]);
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

  function setCustomization(name: ColorKey, value: string) {
    const id = currentTheme().id;
    settings = {
      ...settings,
      colorCustomizations: { ...settings.colorCustomizations, [id]: { ...settings.colorCustomizations[id], [name]: value } },
    };
  }

  for (const section of $$("[data-settings-group]", dialog)) {
    for (const [key, field] of Object.entries(groups[section.dataset.settingsGroup!]!)) {
      const label = document.createElement("label");
      label.textContent = field.label;
      const input = document.createElement("input");
      input.type = field.type;
      if (field.type === "number") {
        input.min = String(field.min);
        input.max = String(field.max);
        input.step = String(field.step);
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
    // 旧テーマの互換キー。分割境界の操作領域は現在すべて共通値。
    if (key === "explorerSplitGap") continue;
    const label = document.createElement("label");
    label.textContent = field.label;
    const input = document.createElement("input");
    input.type = "number";
    input.min = String(field.min);
    input.max = String(field.max);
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
  $("[data-import-theme]", dialog).addEventListener("click", () => importInput.click());
  importInput.addEventListener("change", async () => {
    const [file] = importInput.files!;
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
  $("[data-reset-metrics]", dialog).addEventListener("click", () => {
    const metrics = Object.entries(typography).filter(([, field]) => field.type === "number");
    settings = { ...settings, ...Object.fromEntries(metrics.map(([key, field]) => [key, (field as NumberField).value])) };
    commit();
  });
  const tabs = $$("[data-settings-tab]", dialog);
  const tabKey = "poem-settings-tab";
  let lastTab = "design";
  try {
    const saved = localStorage.getItem(tabKey);
    if (tabs.some(tab => tab.dataset.settingsTab === saved)) lastTab = saved!;
  } catch { /* この起動中の選択を保持する。 */ }
  function selectTab(name: string, focus = false) {
    lastTab = name;
    try { localStorage.setItem(tabKey, name); } catch { /* この起動中は保持する。 */ }
    stopRecording();
    for (const tab of tabs) {
      const selected = tab.dataset.settingsTab === name;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
      $(`[data-settings-panel="${tab.dataset.settingsTab}"]`, dialog).hidden = !selected;
      if (selected && focus) tab.focus();
    }
    if (name === "shortcuts") renderShortcuts();
    if (name === "proofreading") renderRules();
  }
  for (const [index, tab] of tabs.entries()) {
    tab.addEventListener("click", () => selectTab(tab.dataset.settingsTab!));
    tab.addEventListener("keydown", event => {
      const step = ({ ArrowLeft: -1, ArrowRight: 1 } as Record<string, number>)[event.key];
      if (!step) return;
      event.preventDefault();
      selectTab(tabs[(index + step + tabs.length) % tabs.length]!.dataset.settingsTab!, true);
    });
  }

  const shortcutList = $("[data-shortcut-list]", dialog);
  const resetShortcuts = $<HTMLButtonElement>("[data-reset-shortcuts]", dialog);
  let recording: { id: string } | null = null;

  // 失敗の理由は、操作中のキー欄にその場で出す。次の入力か再描画で消える。
  function showKeyError(display: Element | null, message: string) {
    if (!display) return;
    display.textContent = message;
    (display as HTMLElement).dataset.error = "true";
  }

  function keyCap(part: string) {
    const cap = document.createElement("kbd");
    // 記号はフォントで字形や位置が変わるので、アイコンで描く。
    const symbol = keySymbols[part];
    if (symbol) { cap.append(iconNode(symbol.icon)); cap.setAttribute("aria-label", symbol.name); }
    else cap.textContent = part;
    return cap;
  }

  // 録画中は、押されている修飾キーをキー欄に出す。
  function showHeldModifiers(event: KeyboardEvent) {
    const display = shortcutList.querySelector<HTMLElement>('.shortcut-keys[data-recording="true"]');
    if (!display) return;
    delete display.dataset.error;
    const held = [event.ctrlKey && "Ctrl", event.altKey && "Alt", event.shiftKey && "Shift", event.metaKey && "Meta"].filter(Boolean);
    if (!held.length) { display.textContent = "キーを押す…"; return; }
    const combo = document.createElement("span");
    combo.className = "shortcut-combo";
    combo.append(...keyParts(`${held.join("-")}-a`).slice(0, -1).map(keyCap));
    display.replaceChildren(combo, "…");
  }

  // 通常のキーを離したときは、直前のエラー表示を消さない。
  function onRecordKeyUp(event: KeyboardEvent) {
    if (/^(Shift|Control|Alt|Meta)$/.test(event.key)) showHeldModifiers(event);
  }

  function startListening() {
    window.addEventListener("keydown", onRecordKey, true);
    window.addEventListener("keyup", onRecordKeyUp, true);
  }
  function stopListening() {
    window.removeEventListener("keydown", onRecordKey, true);
    window.removeEventListener("keyup", onRecordKeyUp, true);
  }

  function stopRecording() {
    if (!recording) return;
    recording = null;
    stopListening();
    if (dialog.querySelector("[data-shortcut-list]:not([hidden])")) renderShortcuts();
  }

  function onRecordKey(event: KeyboardEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    const { id } = recording!;
    const key = recordedKey(event);
    if (!key) { showHeldModifiers(event); return; }
    if (event.key === "Escape" && !event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey) {
      stopRecording();
      return;
    }
    if (!assignable(key)) {
      showKeyError(shortcutList.querySelector('.shortcut-keys[data-recording="true"]'), `${formatKey(key)} は修飾キーが必要です`);
      return;
    }
    if (reservedKey(key)) {
      showKeyError(shortcutList.querySelector('.shortcut-keys[data-recording="true"]'), `${formatKey(key)} は固定キーです`);
      return;
    }
    const other = bindings.conflict(id, key);
    if (other) {
      showKeyError(shortcutList.querySelector('.shortcut-keys[data-recording="true"]'), `${formatKey(key)} は「${other.label}」で使用中です`);
      return;
    }
    bindings.set(id, [key]);
    recording = null;
    stopListening();
    renderShortcuts();
  }

  function renderShortcuts() {
    resetShortcuts.disabled = !bindings.anyCustomized();
    shortcutList.replaceChildren(...groupNames.map(group => {
      const set = document.createElement("fieldset");
      set.className = "shortcut-group";
      const legend = document.createElement("legend");
      legend.textContent = group;
      set.append(legend, ...commands.filter(command => command.group === group).map(command => {
        const row = document.createElement("div");
        row.className = "shortcut-row";
        row.dataset.command = command.id;
        row.dataset.customized = String(bindings.customized(command.id));
        const name = document.createElement("span");
        name.textContent = command.label;
        const keys = bindings.keys(command.id);
        const isRecording = recording?.id === command.id;
        const customized = bindings.customized(command.id);
        const display = document.createElement("button");
        display.type = "button";
        display.className = "shortcut-keys";
        display.setAttribute("aria-label", `${command.label}のショートカットを変更`);
        display.dataset.recording = String(isRecording);
        display.dataset.empty = String(!keys.length && !isRecording);
        if (isRecording || !keys.length) {
          display.textContent = isRecording ? "キーを押す…" : "未設定";
        } else {
          keys.forEach((key, index) => {
            if (index) {
              const separator = document.createElement("span");
              separator.className = "shortcut-or";
              separator.textContent = "または";
              display.append(separator);
            }
            const combo = document.createElement("span");
            combo.className = "shortcut-combo";
            combo.append(...keyParts(key).map(keyCap));
            display.append(combo);
          });
        }
        const startRecording = () => {
          if (recording?.id === command.id) { stopRecording(); return; }
          if (recording) { recording = null; stopListening(); }
                    recording = { id: command.id };
          startListening();
          renderShortcuts();
          shortcutList.querySelector<HTMLElement>('.shortcut-keys[data-recording="true"]')?.focus();
        };
        display.addEventListener("click", startRecording);
        // 変更済みなら初期値に戻す操作、そうでなければ編集の操作になる。
        const button = document.createElement("button");
        button.type = "button";
        button.className = "list-row-action";
        button.dataset.recording = String(isRecording);
        if (customized && !isRecording) {
          const label = `${command.label}のショートカットを初期値に戻す`;
          button.append(iconNode("reset"));
          button.title = label;
          button.setAttribute("aria-label", label);
          button.addEventListener("click", () => {
            stopRecording();
            const other = bindings.resetConflict(command.id);
            if (other) {
              showKeyError(display, `初期値は「${other.label}」で使用中です`);
              return;
            }
            bindings.reset(command.id);
                        renderShortcuts();
          });
        } else {
          const label = `${command.label}のショートカットを変更`;
          button.append(iconNode("edit"));
          button.title = label;
          button.setAttribute("aria-label", label);
          button.addEventListener("click", startRecording);
        }
        row.append(name, display, button);
        return row;
      }));
      return set;
    }));
  }

  resetShortcuts.addEventListener("click", () => {
    stopRecording();
    bindings.resetAll();
    renderShortcuts();
  });

  const ruleForm = $<HTMLFormElement>("[data-rule-form]", dialog);
  const ruleFile = $<HTMLInputElement>("[data-rule-file]", dialog);
  const ruleStatus = $("[data-rule-status]", dialog);
  const ruleFilter = $<HTMLInputElement>("[data-rule-filter]", dialog);
  const ruleCount = $("[data-rule-count]", dialog);
  const ruleList = $("[data-rule-list]", dialog);
  const ruleMore = $<HTMLButtonElement>("[data-rule-more]", dialog);
  const ruleEmpty = $("[data-rule-empty]", dialog);
  const enableRules = $<HTMLButtonElement>("[data-enable-rules]", dialog);
  const clearRules = $<HTMLButtonElement>("[data-clear-rules]", dialog);
  let ruleLimit = ruleListLimit;

  function showRuleStatus(message: string, failed = false) {
    ruleStatus.textContent = message;
    ruleStatus.dataset.failed = String(failed);
    ruleStatus.hidden = !message;
  }

  // 反映して、保存できなかったときはその旨を知らせる。
  function applyRules(book: typeof notationRules.book, message: string) {
    const saved = notationRules.set(book);
    showRuleStatus(saved ? message : `${message}\n保存できませんでした。この起動中だけ有効です`, !saved);
  }

  function renderRules() {
    // 一覧を作り直すとフォーカスが外れるので、操作中の要素を覚えて戻す。
    const active = document.activeElement as HTMLElement | null;
    const focusKey = active && ruleList.contains(active) ? active.dataset.focusKey : undefined;
    const focusIndex = focusKey ? [...ruleList.children].findIndex(item => item.contains(active)) : -1;
    const wasFooter = active === enableRules || active === clearRules;
    const { book, rules } = notationRules;
    const custom = new Set(book.custom.map(rule => rule.actual));
    const entries = [
      ...book.custom.map(rule => ({ rule, builtin: false, enabled: true })),
      ...builtinRules.filter(rule => !custom.has(rule.actual))
        .map(rule => ({ rule, builtin: true, enabled: !book.disabled.includes(rule.actual) })),
    ];
    const query = ruleFilter.value.trim();
    const matched = query ? entries.filter(({ rule }) => rule.actual.includes(query) || rule.replacement.includes(query)) : entries;
    ruleCount.textContent = `${rules.length.toLocaleString("ja")}件が有効 / 全${entries.length.toLocaleString("ja")}件`;
    ruleList.replaceChildren(...matched.slice(0, ruleLimit).map(({ rule, builtin, enabled }) => {
      const item = document.createElement("li");
      item.dataset.enabled = String(enabled);
      const label = document.createElement(builtin ? "label" : "div");
      label.className = "proofreading-rule-label";
      const text = document.createElement("span");
      text.className = "proofreading-rule-text";
      text.textContent = `${rule.actual} → ${rule.replacement}`;
      text.title = text.textContent;
      if (builtin) {
        const check = document.createElement("input");
        check.type = "checkbox";
        check.checked = enabled;
        check.dataset.focusKey = "builtin:" + rule.actual;
        check.setAttribute("aria-label", `「${rule.actual}」のルールを有効にする`);
        check.addEventListener("change", () => {
          if (!notationRules.set(setBuiltinEnabled(notationRules.book, rule.actual, check.checked))) {
            showRuleStatus("保存できませんでした。この起動中だけ有効です", true);
          }
        });
        label.append(check, text);
      } else {
        const state = document.createElement("span");
        state.setAttribute("aria-hidden", "true");
        label.append(state, text);
      }
      const kind = document.createElement("small");
      kind.textContent = builtin ? "標準" : "追加";
      item.append(label, kind);
      const actions = document.createElement("span");
      actions.className = "proofreading-rule-actions";
      if (!builtin) {
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "list-row-action";
        remove.append(iconNode("trash"));
        remove.title = `「${rule.actual}」のルールを削除`;
        remove.dataset.focusKey = "custom:" + rule.actual;
        remove.setAttribute("aria-label", `「${rule.actual}」のルールを削除`);
        remove.addEventListener("click", () => {
          applyRules(removeCustomRule(notationRules.book, rule.actual), `「${rule.actual}」を削除しました`);
        });
        actions.append(remove);
      }
      item.append(actions);
      return item;
    }));
    ruleMore.hidden = matched.length <= ruleLimit;
    ruleEmpty.hidden = matched.length > 0;
    enableRules.disabled = !book.disabled.length;
    clearRules.disabled = !book.custom.length;
    if (focusKey || (wasFooter && (active as HTMLButtonElement).disabled)) {
      // 削除された行の位置を引き継ぐ。末尾なら前の行、一覧が空なら絞り込み欄へ戻す。
      const neighbor = focusIndex < 0 ? null : ruleList.children.item(Math.min(focusIndex, ruleList.children.length - 1));
      (ruleList.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(focusKey ?? "")}"]`) ??
        neighbor?.querySelector<HTMLElement>("[data-focus-key]") ?? ruleFilter).focus();
    }
  }

  notationRules.subscribe(() => { if (dialog.open) renderRules(); });
  ruleFilter.addEventListener("input", () => { ruleLimit = ruleListLimit; renderRules(); });
  ruleMore.addEventListener("click", () => { ruleLimit += ruleListLimit; renderRules(); });
  ruleForm.addEventListener("submit", event => {
    event.preventDefault();
    const data = new FormData(ruleForm);
    const actual = String(data.get("actual")).trim(), replacement = String(data.get("replacement")).trim();
    const problem = ruleProblem(actual, replacement);
    if (problem) { showRuleStatus(`追加できません: ${problem}`, true); return; }
    const result = addRules(notationRules.book, [{ actual, replacement }]);
    if (result.overflow) { showRuleStatus(`追加できません: ルールは${maxCustomRules.toLocaleString("ja")}件までです`, true); return; }
    ruleFilter.value = "";
    ruleForm.reset();
    applyRules(result.book, result.updated ? `「${actual}」のルールを更新しました` : `「${actual}」を追加しました`);
    $<HTMLInputElement>("[name=actual]", ruleForm).focus();
  });
  $("[data-import-rules]", dialog).addEventListener("click", () => ruleFile.click());
  ruleFile.addEventListener("change", async () => {
    const [file] = ruleFile.files!;
    ruleFile.value = "";
    if (!file) return;
    if (file.size > maxRuleFileSize) { showRuleStatus("読み込めません: ファイルが大きすぎます（256KBまで）", true); return; }
    let text: string;
    const bytes = await file.arrayBuffer();
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      text = new TextDecoder("shift_jis").decode(bytes); // Excel が書き出す CSV など
    }
    const { rules, problems } = parseRules(text);
    const notes = problems.length
      ? "\n" + problems.slice(0, 6).join("\n") + (problems.length > 6 ? `\n…ほか${problems.length - 6}件` : "") : "";
    if (!rules.length) { showRuleStatus("読み込めるルールがありません。" + notes, true); return; }
    const result = addRules(notationRules.book, rules);
    const changed = result.added + result.updated > 0;
    const saved = changed ? notationRules.set(result.book) : true;
    const parts = [`${result.added}件を追加`, ...(result.updated ? [`${result.updated}件を更新`] : [])];
    const skipped = rules.length - result.added - result.updated;
    if (skipped) parts.push(`${skipped}件は登録済みのため変更なし`);
    if (result.overflow) parts.push(`${result.overflow}件は上限（${maxCustomRules.toLocaleString("ja")}件）のため追加できず`);
    showRuleStatus(`${file.name} から読み込みました: ${parts.join("、")}${notes}` +
      (saved ? "" : "\n保存できませんでした。この起動中だけ有効です"), problems.length > 0 || result.overflow > 0 || !saved);
  });
  enableRules.addEventListener("click", () => {
    applyRules({ ...notationRules.book, disabled: [] }, "標準ルールをすべて有効にしました");
  });
  clearRules.addEventListener("click", async () => {
    const count = notationRules.book.custom.length;
    if (!await confirmDialog({ title: "追加した校正ルールを削除しますか？", message: `追加した${count.toLocaleString("ja")}件のルールをすべて削除します。`, confirmLabel: "削除", destructive: true })) return;
    applyRules({ ...notationRules.book, custom: [] }, `${count.toLocaleString("ja")}件のルールを削除しました`);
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
  dialog.addEventListener("cancel", event => {
    if (recording) { event.preventDefault(); stopRecording(); }
  });
  const settingsSurface = bindDialog(dialog, { initialFocus: () => $("[data-close-settings]", dialog), restoreFocus: () => view.focus() });
  dialog.addEventListener("close", () => {
    stopRecording();
    lastRemoved = null;
  });
  apply();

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
    showStatus("");
    showRuleStatus("");
    ruleFilter.value = "";
    ruleLimit = ruleListLimit;
    sync();
    selectTab(tab);
    settingsSurface.show();
  }

  return {
    dialog,
    toggleBackdrop,
    open: (tab?: string) => open(tabs.some(item => item.dataset.settingsTab === tab) ? tab : undefined),
  };
}
