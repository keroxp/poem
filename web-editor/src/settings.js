import "./settings.css";

const storageKey = "narrative-editor-settings-v2";
const legacyStorageKey = "narrative-editor-settings-v1";
const previousDefaultWidth = 700;
const presets = {
  system: { label: "システム" },
  paper: { label: "ペーパー", colors: ["#fafafa", "#262626", "#245cc5"] },
  sepia: { label: "セピア", colors: ["#f4ecd8", "#493d2a", "#87521c"] },
  midnight: { label: "ミッドナイト", colors: ["#1e2430", "#dde4ef", "#91baff"] },
};
const metric = (label, value, min, max, step = 1) => ({ label, type: "number", value, min, max, step });
const color = (label, fallback) => ({ label, type: "color", fallback });
const font = (fallback, placeholder) => ({ label: "フォント", type: "text", fallback, placeholder });

const paletteKeys = ["background", "text", "accent"];

const groups = {
  "配色": {
    preset: { label: "配色プリセット", type: "select", value: "system" },
    background: color("背景色", "--paper"),
    text: color("文字色", "--text"),
    accent: color("アクセント色", "--accent"),
  },
  "本文": {
    bodyFont: font("var(--editor-system-font)", "システムフォント"),
    fontSize: metric("フォントサイズ", 15, 11, 28),
    lineHeight: metric("行の高さ", 28, 16, 56),
    wrapWidth: metric("折り返し幅", 840, 360, 1400, 10),
  },
  "見出し": {
    headingFont: font("var(--editor-body-font)", "本文と同じ"),
    headingText: color("文字色", "--text"),
    headingSize: metric("フォントサイズ", 18, 11, 40),
    headingHeight: metric("行の高さ", 28, 16, 72),
  },
  "引用": {
    quoteFont: font("var(--editor-body-font)", "本文と同じ"),
    quoteText: color("文字色", "--muted"),
    quoteBackground: color("背景色", "--surface"),
    quoteBar: color("引用線の色", "--muted"),
    quoteHeight: metric("行の高さ", 24, 16, 56),
  },
  "コードブロック": {
    codeFont: font("var(--editor-system-mono)", "システム等幅フォント"),
    codeText: color("文字色", "--text"),
    codeBackground: color("背景色", "--surface"),
    codeHeight: metric("行の高さ", 22, 16, 56),
  },
};
const fields = Object.assign({}, ...Object.values(groups));

function normalized(key, value) {
  const field = fields[key];
  if (field.type === "select") return Object.hasOwn(presets, value) ? value : field.value;
  if (field.type === "color") return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : "";
  if (field.type === "text") return typeof value === "string" ? value.trim().slice(0, 120) : "";
  if (typeof value !== "number" || !Number.isFinite(value)) return field.value;
  return Math.max(field.min, Math.min(field.max, Math.round(value)));
}

function load() {
  let saved;
  try {
    const current = localStorage.getItem(storageKey);
    saved = JSON.parse(current ?? localStorage.getItem(legacyStorageKey));
    if (current === null && saved?.wrapWidth === previousDefaultWidth) {
      saved.wrapWidth = fields.wrapWidth.value;
    }
  } catch {
    saved = null;
  }
  return Object.fromEntries(Object.keys(fields).map(key => [key, normalized(key, saved?.[key])]));
}

function variable(key) {
  if (paletteKeys.includes(key)) return fields[key].fallback;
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

export function installEditorSettings(view, desktop) {
  const values = load();
  const dialog = document.querySelector("#editor-settings");
  const controls = new Map();
  const resetColors = dialog.querySelector("[data-reset-colors]");
  const resetQuote = dialog.querySelector("[data-reset-quote]");
  const root = document.documentElement;
  const scheme = matchMedia("(prefers-color-scheme: dark)");
  let nativeAppearance;

  function apply() {
    const palette = presets[values.preset].colors ?? [];
    for (const [index, key] of paletteKeys.entries()) {
      const color = values[key] || palette[index];
      if (color) root.style.setProperty(variable(key), color);
      else root.style.removeProperty(variable(key));
    }
    for (const [key, field] of Object.entries(fields)) {
      if (field.type === "select" || paletteKeys.includes(key)) continue;
      const value = values[key];
      if (field.type === "number") root.style.setProperty(variable(key), value + "px");
      else if (field.type === "text") {
        root.style.setProperty(variable(key), value ? JSON.stringify(value) + ", " + field.fallback : field.fallback);
      } else {
        root.style.setProperty(variable(key), value || (key === "quoteBackground" ? "transparent" : `var(${field.fallback})`));
      }
    }
    const background = hex(getComputedStyle(root).getPropertyValue("--paper").trim(), "#faf9f6");
    const [r, g, b] = background.slice(1).match(/../g).map(value => Number.parseInt(value, 16));
    const source = values.preset === "system" && !values.background ? "system"
      : (0.2126 * r + 0.7152 * g + 0.0722 * b) < 128 ? "dark" : "light";
    root.style.colorScheme = source === "system" ? "light dark" : source;
    if (nativeAppearance?.source !== source || nativeAppearance.background !== background) {
      nativeAppearance = { source, background };
      desktop.setAppearance(source, background);
    }
    view.requestMeasure();
  }

  function sync() {
    const style = getComputedStyle(root);
    for (const [key, input] of controls) {
      input.value = fields[key].type === "color"
        ? values[key] || hex(style.getPropertyValue(key === "quoteBackground"
          ? "--paper" : variable(key)).trim(), "#faf9f6")
        : values[key];
    }
    resetColors.disabled = !Object.keys(fields).some(key => fields[key].type === "color" && values[key]);
    resetQuote.disabled = !values.quoteBackground;
  }

  function commit(refresh = false) {
    localStorage.setItem(storageKey, JSON.stringify(values));
    apply();
    if (refresh) sync();
    else {
      resetColors.disabled = !Object.keys(fields).some(key => fields[key].type === "color" && values[key]);
      resetQuote.disabled = !values.quoteBackground;
    }
  }

  function clearColors() {
    for (const key of Object.keys(fields)) if (fields[key].type === "color") values[key] = "";
  }

  for (const section of dialog.querySelectorAll("[data-settings-group]")) {
    const group = groups[section.dataset.settingsGroup];
    for (const [key, field] of Object.entries(group)) {
      const label = document.createElement("label");
      label.textContent = field.label;
      const input = document.createElement(field.type === "select" ? "select" : "input");
      if (field.type === "select") {
        for (const [value, preset] of Object.entries(presets)) {
          input.add(new Option(preset.label, value));
        }
      } else {
        input.type = field.type;
        if (field.type === "number") {
          input.min = field.min;
          input.max = field.max;
          input.step = field.step;
        }
        if (field.type === "text") {
          input.placeholder = field.placeholder;
          input.setAttribute("list", "editor-font-suggestions");
        }
      }
      input.dataset.setting = key;
      input.addEventListener(field.type === "color" ? "input" : "change", () => {
        values[key] = normalized(key, field.type === "number" ? input.valueAsNumber : input.value);
        if (key === "preset") clearColors();
        commit(field.type !== "color");
      });
      if (field.type === "color") input.addEventListener("change", sync);
      label.append(input);
      section.insertBefore(label, section.querySelector("button"));
      controls.set(key, input);
    }
  }

  resetColors.addEventListener("click", () => { clearColors(); commit(true); });
  resetQuote.addEventListener("click", () => { values.quoteBackground = ""; commit(true); });
  dialog.querySelector("[data-reset-metrics]").addEventListener("click", () => {
    for (const [key, field] of Object.entries(fields)) if (field.type === "number") values[key] = field.value;
    commit(true);
  });
  dialog.querySelector("[data-close-settings]").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => view.focus());
  scheme.addEventListener("change", () => {
    if (values.preset === "system") {
      apply();
      if (dialog.open) sync();
    }
  });
  apply();

  return {
    dialog,
    open() {
      if (dialog.open) return;
      sync();
      dialog.showModal();
    },
  };
}
