// テーマと設定のモデル。DOM に依存しないので Node でテストできる。仕様は THEME.md を参照。
//
// VS Code と同じく、見た目を次の2つに分ける。
// - テーマ（JSON）: 色と文字装飾。組み込みテーマも読み込んだテーマも同じ形式。
// - 設定: 使うテーマの選択、テーマごとの配色カスタマイズ、フォントなどの文字組み。

// ---- 型 ----

export type ThemeType = "light" | "dark";
export type ColorKey = keyof typeof colorVariables;
export type DecorationTarget = keyof typeof decorationTargets;
export type FontKey = "bodyFont" | "headingFont" | "quoteFont" | "codeFont";
export type DecorationStyle = Record<string, string | number>;
export type Decorations = Partial<Record<DecorationTarget, DecorationStyle>>;

export interface Theme {
  name: string;
  type: ThemeType;
  colors: Partial<Record<ColorKey, string>>;
  shape: Record<string, number>;
  fonts: Partial<Record<FontKey, string[]>>;
  decorations: Decorations;
}
export type ListedTheme = Theme & { id: string; builtin: boolean };
export interface UserTheme { id: string; name: string; source: string }

export type ColorCustomizations = Partial<Record<ColorKey, string>>;
export type ShapeCustomizations = Record<string, number>;

export interface NumberField { label: string; type: "number"; value: number; min: number; max: number; step: number }
export interface TextField { label: string; type: "text"; fallback: string; placeholder: string }
export interface ColorField { label: string; type: "color"; key: ColorKey }
export type SettingField = NumberField | TextField | ColorField;

export interface Settings {
  colorTheme: string;
  colorCustomizations: Record<string, ColorCustomizations>;
  shapeCustomizations: Record<string, ShapeCustomizations>;
  [key: string]: any;
}

export interface RemovedUserTheme {
  item: UserTheme;
  index: number;
  wasSelected: boolean;
  customizations: ColorCustomizations | undefined;
  shapeCustomizations: ShapeCustomizations | undefined;
}

// ---- テーマの色 ----

// テーマの色名 → CSS 変数。
export const colorVariables = {
  background: "--paper",
  foreground: "--text",
  muted: "--muted",
  markup: "--markup",
  accent: "--accent",
  error: "--error",
  border: "--border",
  surface: "--surface",
  code: "--code",
  mark: "--mark",
  "heading.foreground": "--editor-heading-text",
  "quote.foreground": "--editor-quote-text",
  "quote.background": "--editor-quote-background",
  "quote.border": "--editor-quote-bar",
  "codeBlock.foreground": "--editor-code-text",
  "codeBlock.background": "--editor-code-background",
  "ruby.foreground": "--editor-ruby-text",
};

// 基本色の既定値。テーマに書かれていない色はテーマの type に応じてここから補う。
export const defaultColors: Record<ThemeType, Record<string, string>> = {
  light: {
    background: "#fafafa", foreground: "#262626", muted: "#696864", markup: "#74736e", accent: "#245cc5",
    error: "#a22732", border: "#e5e4e1", surface: "#f3f3f1", code: "#eeeeec", mark: "#e4e7ef",
  },
  dark: {
    background: "#1e2430", foreground: "#dde4ef", muted: "#a2aec1", markup: "#9aa7bf", accent: "#91baff",
    error: "#ff9fa7", border: "#343d4d", surface: "#252d3b", code: "#292f3b", mark: "#34425b",
  },
};

// 要素の色の既定値。基本色を参照する（null は透明）。
export const derivedColors: Record<string, string | null> = {
  "heading.foreground": "foreground",
  "quote.foreground": "muted",
  "quote.background": null,
  "quote.border": "muted",
  "codeBlock.foreground": "foreground",
  "codeBlock.background": "surface",
  "ruby.foreground": "muted",
};

// 基本色の名前。要素の色は色の値の代わりにこの名前を書くと、その基本色を参照する。
export const baseColorKeys = Object.keys(defaultColors.light);

const cssColor = /^(#[0-9a-f]{3,4}|#[0-9a-f]{6}|#[0-9a-f]{8}|transparent)$/i;
export const isColor = (value: unknown): value is string => typeof value === "string" && cssColor.test(value);

// ---- 文字装飾 ----

// JSON の装飾名 → CSS セレクタ。
export const decorationTargets = {
  bold: ".note-strong",
  italic: ".note-emphasis",
  underline: ".note-underline",
  strike: ".note-strike",
  inlineCode: ".note-inline-code",
  emphasis: ".note-dots",
  ruby: ".note-ruby",
  link: ".note-link",
};

const emphasisShape = /^((filled|open) )?(dot|circle|double-circle|triangle|sesame)$|^(filled|open)$/;

const decorationLine = /^(none|(underline|line-through|overline)( (underline|line-through|overline))*)$/;
const oneOf = (...allowed: unknown[]) => (value: unknown) => allowed.includes(value);
const decorationColor = (value: unknown) => isColor(value) || (typeof value === "string" && value.toLowerCase() === "currentcolor");
const colorHint = "#rrggbb などの色";
const validFontName = (value: unknown): value is string => typeof value === "string" && value.trim() !== "" &&
  value.length <= 120 && !/\p{Cc}/u.test(value);
const genericFonts = new Set(["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui"]);
const themeFontKeys: FontKey[] = ["bodyFont", "headingFont", "quoteFont", "codeFont"];

interface PropertySpec {
  css: string;
  valid: (value: unknown) => boolean;
  hint: string;
  format?: (value: any) => string;
  only?: string[];
}

export const decorationProperties: Record<string, PropertySpec> = {
  color: { css: "color", valid: decorationColor, hint: colorHint },
  backgroundColor: { css: "background-color", valid: decorationColor, hint: colorHint },
  fontWeight: {
    css: "font-weight",
    valid: value => ["normal", "bold", ...Array.from({ length: 9 }, (_, i) => String((i + 1) * 100))].includes(String(value)),
    hint: "normal、bold、または100〜900の100刻み",
    format: String,
  },
  fontStyle: { css: "font-style", valid: oneOf("normal", "italic", "oblique"), hint: "normal・italic・oblique" },
  textDecorationLine: {
    css: "text-decoration-line",
    valid: value => typeof value === "string" && decorationLine.test(value),
    hint: "none、または underline・line-through・overline を空白区切り",
  },
  textDecorationStyle: {
    css: "text-decoration-style",
    valid: oneOf("solid", "double", "dotted", "dashed", "wavy"),
    hint: "solid・double・dotted・dashed・wavy",
  },
  textDecorationColor: { css: "text-decoration-color", valid: decorationColor, hint: colorHint },
  fontFamily: {
    css: "font-family",
    valid: validFontName,
    hint: "フォント名（120文字以内）",
    format: value => JSON.stringify(value.trim()),
  },
  borderRadius: {
    css: "border-radius",
    valid: value => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 16,
    hint: "0〜16",
    format: value => value + "px",
    only: ["inlineCode"],
  },
  textEmphasisStyle: {
    css: "text-emphasis-style",
    valid: value => typeof value === "string" && emphasisShape.test(value),
    hint: "filled・open と dot・circle・double-circle・triangle・sesame の組み合わせ",
    only: ["emphasis"],
  },
  textEmphasisColor: { css: "text-emphasis-color", valid: decorationColor, hint: colorHint, only: ["emphasis"] },
};

const propertiesFor = (target: string) => Object.keys(decorationProperties)
  .filter(property => !decorationProperties[property].only || decorationProperties[property].only.includes(target));

// ---- テーマ JSON の検証 ----

export class ThemeError extends Error {
  problems: string[];

  constructor(problems: string[]) {
    super(problems.join("\n"));
    this.name = "ThemeError";
    this.problems = problems;
  }
}

const isObject = (value: unknown): value is Record<string, any> => value !== null && typeof value === "object" && !Array.isArray(value);

export const shapeFields: Record<string, { label: string; css: string; value: number; min: number; max: number }> = {
  controlRadius: { label: "ボタン・入力欄の角丸", css: "--theme-control-radius", value: 6, min: 0, max: 24 },
  panelRadius: { label: "パネルの角丸", css: "--theme-panel-radius", value: 14, min: 0, max: 24 },
  codeBlockRadius: { label: "コードブロックの角丸", css: "--theme-code-block-radius", value: 5, min: 0, max: 24 },
  inlineCodeRadius: { label: "インラインコードの角丸", css: "--theme-inline-code-radius", value: 4, min: 0, max: 16 },
  borderWidth: { label: "枠線の太さ", css: "--theme-border-width", value: 1, min: 1, max: 4 },
  explorerPadding: { label: "サイドバーの余白", css: "--theme-explorer-padding", value: 14, min: 0, max: 32 },
  explorerGap: { label: "サイドバーの項目間隔", css: "--theme-explorer-gap", value: 16, min: 0, max: 40 },
  explorerSplitGap: { label: "道具の境目の余白", css: "--theme-explorer-split-gap", value: 16, min: 0, max: 40 },
  explorerBorderWidth: { label: "サイドバーの枠線の太さ", css: "--theme-explorer-border-width", value: 1, min: 0, max: 4 },
};

function validShape(key: string, value: unknown): value is number {
  return Object.hasOwn(shapeFields, key) && Number.isInteger(value) &&
    (value as number) >= shapeFields[key]!.min && (value as number) <= shapeFields[key]!.max;
}

function unknownKeys(object: object, allowed: string[], path: string, problems: string[]) {
  for (const key of Object.keys(object)) {
    if (!allowed.includes(key)) problems.push(`${path}${key}: 未対応の項目です`);
  }
}

export function validateDecorations(input: unknown, problems: string[] = [], path = "decorations."): Decorations {
  const result: Decorations = {};
  if (!isObject(input)) {
    problems.push(path.slice(0, -1) + ": オブジェクトで指定してください");
    return result;
  }
  unknownKeys(input, Object.keys(decorationTargets), path, problems);
  for (const target of Object.keys(decorationTargets) as DecorationTarget[]) {
    if (!Object.hasOwn(input, target)) continue;
    const style = input[target];
    const where = path + target;
    if (!isObject(style)) {
      problems.push(`${where}: オブジェクトで指定してください`);
      continue;
    }
    unknownKeys(style, propertiesFor(target), where + ".", problems);
    const clean: DecorationStyle = {};
    for (const property of propertiesFor(target)) {
      const spec = decorationProperties[property]!;
      if (!Object.hasOwn(style, property)) continue;
      if (spec.valid(style[property])) clean[property] = style[property];
      else problems.push(`${where}.${property}: ${spec.hint}で指定してください`);
    }
    if (Object.keys(clean).length) result[target] = clean;
  }
  return result;
}

// テーマ JSON を検証して、CSS への変換に使う項目を取り出す。
export function validateTheme(data: any): Theme {
  if (!isObject(data)) throw new ThemeError(["最上位はオブジェクトにしてください"]);
  const problems: string[] = [];
  if (!["poem-theme", "narrative-theme"].includes(data.format)) {
    problems.push('format: "poem-theme" を指定してください');
  }
  if (data.version !== 1) problems.push("version: 1 を指定してください");
  if (data.name !== undefined && (typeof data.name !== "string" || data.name.trim().length > 80)) {
    problems.push("name: 80文字以内の文字列で指定してください");
  }
  if (!Object.hasOwn(defaultColors, data.type)) problems.push('type: "light" または "dark" を指定してください');
  unknownKeys(data, ["format", "version", "name", "type", "colors", "shape", "fonts", "decorations"], "", problems);

  const colors: Record<string, string> = {};
  if (data.colors !== undefined) {
    if (!isObject(data.colors)) problems.push("colors: オブジェクトで指定してください");
    else {
      unknownKeys(data.colors, Object.keys(colorVariables), "colors.", problems);
      for (const key of Object.keys(colorVariables)) {
        if (!Object.hasOwn(data.colors, key)) continue;
        const value = data.colors[key];
        if (isColor(value) || (Object.hasOwn(derivedColors, key) && baseColorKeys.includes(value))) colors[key] = value;
        else if (Object.hasOwn(derivedColors, key)) {
          problems.push(`colors.${key}: ${colorHint}、または基本色の名前（${baseColorKeys.join("・")}）で指定してください`);
        } else problems.push(`colors.${key}: ${colorHint}で指定してください`);
      }
    }
  }
  const shape: Record<string, number> = {};
  if (data.shape !== undefined) {
    if (!isObject(data.shape)) problems.push("shape: オブジェクトで指定してください");
    else {
      unknownKeys(data.shape, Object.keys(shapeFields), "shape.", problems);
      for (const [key, field] of Object.entries(shapeFields)) {
        if (!Object.hasOwn(data.shape, key)) continue;
        if (validShape(key, data.shape[key])) shape[key] = data.shape[key];
        else problems.push(`shape.${key}: ${field.min}〜${field.max}の整数で指定してください`);
      }
    }
  }
  const fonts: Partial<Record<FontKey, string[]>> = {};
  if (data.fonts !== undefined) {
    if (!isObject(data.fonts)) problems.push("fonts: オブジェクトで指定してください");
    else {
      unknownKeys(data.fonts, themeFontKeys, "fonts.", problems);
      for (const key of themeFontKeys) {
        if (!Object.hasOwn(data.fonts, key)) continue;
        const names = data.fonts[key];
        if (Array.isArray(names) && names.length >= 1 && names.length <= 8 && names.every(validFontName)) {
          fonts[key] = names.map((name: string) => name.trim());
        } else {
          problems.push(`fonts.${key}: フォント名を1〜8件の配列で指定してください`);
        }
      }
    }
  }
  const decorations = data.decorations === undefined ? {} : validateDecorations(data.decorations, problems);
  if (problems.length) throw new ThemeError(problems);
  return { name: data.name?.trim() ?? "", type: data.type, colors, shape, fonts, decorations };
}

export function parseTheme(source: string): Theme {
  let data: unknown;
  try {
    data = JSON.parse(source);
  } catch {
    throw new ThemeError(["JSON として読み取れません"]);
  }
  return validateTheme(data);
}

// ---- CSS への変換 ----

// テーマの色、配色カスタマイズ、type ごとの既定値を合わせ、すべての色を CSS の値にする。
export function resolveColors(theme: Theme, customizations: ColorCustomizations = {}) {
  const colors: Record<string, string> = { ...defaultColors[theme.type], ...theme.colors };
  for (const [key, value] of Object.entries(customizations)) {
    if (Object.hasOwn(colorVariables, key) && isColor(value)) colors[key] = value;
  }
  const values: Record<string, string> = {};
  for (const [key, variable] of Object.entries(colorVariables)) {
    if (baseColorKeys.includes(colors[key]!) && Object.hasOwn(derivedColors, key)) {
      values[variable] = `var(${(colorVariables as Record<string, string>)[colors[key]!]})`;
    } else if (colors[key]) values[variable] = colors[key];
    else values[variable] = derivedColors[key] ? `var(${(colorVariables as Record<string, string>)[derivedColors[key]!]})` : "transparent";
  }
  return values;
}

const decorationScopes = ["#editor", ".settings-preview"];

// 装飾を CSS に変換する。エディタ本体と設定ダイアログの表示例の両方に適用する。
export function decorationCss(decorations: Decorations, inlineCodeRadius?: number) {
  const rules: string[] = [];
  for (const [target, selector] of Object.entries(decorationTargets)) {
    const style = decorations[target as DecorationTarget];
    if (!style) continue;
    const properties = propertiesFor(target);
    const declarations = Object.entries(style)
      .filter(([property, value]) => properties.includes(property) && decorationProperties[property]!.valid(value) &&
        !(target === "inlineCode" && property === "borderRadius" && inlineCodeRadius !== undefined))
      .map(([property, value]) => {
        const spec = decorationProperties[property]!;
        return `${spec.css}: ${(spec.format ?? String)(value)};`;
      });
    if (!declarations.length) continue;
    const selectors = decorationScopes.map(scope => `:root .desktop ${scope} ${selector}, :root ${scope} ${selector}`);
    rules.push(`${selectors.join(",\n")} { ${declarations.join(" ")} }`);
  }
  return rules.join("\n");
}

// テーマを1枚のスタイルシートにする。`:root:root` で style.css の既定値より優先する。
export function themeCss(theme: Theme, colorCustomizations?: ColorCustomizations, shapeCustomizations?: ShapeCustomizations) {
  const shape: Record<string, number> = Object.fromEntries(Object.entries({ ...theme.shape, ...shapeCustomizations })
    .filter(([key, value]) => validShape(key, value)));
  const variables = Object.entries(resolveColors(theme, colorCustomizations))
    .concat(Object.entries(shape).map(([key, value]): [string, string] => [shapeFields[key]!.css, value + "px"]))
    .concat(shape.explorerSplitGap === 0 ? [["--theme-explorer-connected", "1"]] : [])
    .map(([variable, value]) => `  ${variable}: ${value};`).join("\n");
  const decorations = decorationCss(theme.decorations, shape.inlineCodeRadius);
  return `:root:root {\n  color-scheme: ${theme.type};\n${variables}\n}` + (decorations ? "\n" + decorations : "");
}

// ---- テーマ一覧 ----

// 組み込みテーマ。id → JSON。src/themes/*.json の内容と同じ（builtin-themes.js で読み込む）。
export const builtinThemeIds = [
  "paper", "sepia", "midnight", "dark", "ribbon", "linen", "rose-bath", "mode", "kotatsu", "ano-natsu", "eight-bit", "bungo",
  "night-reading",
];
export const fallbackThemes = { light: "paper", dark: "midnight" };
const maxUserThemes = 50;

// 組み込みテーマと読み込んだテーマを1つの一覧にする。
// 読み込んだテーマは { id, name, source }（source は読み込んだ JSON の原文）で保存する。
export function themeList(builtins: Record<string, unknown>, userThemes: UserTheme[]): ListedTheme[] {
  const list: ListedTheme[] = builtinThemeIds.map(id => ({ id, builtin: true, ...validateTheme(builtins[id]) }));
  for (const item of userThemes) list.push({ id: item.id, builtin: false, ...parseTheme(item.source), name: item.name });
  return list;
}

// 保存内容から読み込んだテーマを取り出す。壊れたものは捨てる。
export function readUserThemes(saved: unknown): UserTheme[] {
  const themes: UserTheme[] = [];
  const seen = new Set(builtinThemeIds);
  for (const item of Array.isArray(saved) ? saved : []) {
    if (!isObject(item) || typeof item.id !== "string" || seen.has(item.id)) continue;
    if (typeof item.name !== "string" || !item.name.trim() || typeof item.source !== "string") continue;
    try {
      parseTheme(item.source);
    } catch {
      continue;
    }
    seen.add(item.id);
    themes.push({ id: item.id, name: item.name.trim().slice(0, 80), source: item.source });
    if (themes.length === maxUserThemes) break;
  }
  return themes;
}

export function uniqueThemeName(names: Iterable<string>, name: string) {
  const base = name.trim().slice(0, 80) || "テーマ";
  const taken = new Set(names);
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    if (!taken.has(`${base} (${n})`)) return `${base} (${n})`;
  }
}

// JSON を検証して一覧の末尾に追加する。既存のテーマは変更しない。
export function addUserTheme(userThemes: UserTheme[], existingNames: Iterable<string>, source: string, fallbackName: string, id: string) {
  const theme = parseTheme(source);
  if (userThemes.length >= maxUserThemes) {
    throw new ThemeError([`読み込めるテーマは${maxUserThemes}件までです。不要なテーマを削除してください`]);
  }
  const item: UserTheme = { id, name: uniqueThemeName(existingNames, theme.name || fallbackName), source };
  return { userThemes: [...userThemes, item], item };
}

// ---- 設定 ----

const metric = (label: string, value: number, min: number, max: number, step = 1): NumberField => ({ label, type: "number", value, min, max, step });
const font = (fallback: string, placeholder: string): TextField => ({ label: "フォント", type: "text", fallback, placeholder });
const color = (label: string, key: ColorKey): ColorField => ({ label, type: "color", key });

// 設定ダイアログの項目。color はテーマの色をカスタマイズする（key はテーマの色名）。
export const groups: Record<string, Record<string, SettingField>> = {
  "配色": {
    background: color("背景色", "background"),
    foreground: color("文字色", "foreground"),
    accent: color("アクセント色", "accent"),
  },
  "本文": {
    bodyFont: font("var(--editor-system-font)", "システムフォント"),
    fontSize: metric("フォントサイズ", 15, 11, 28),
    lineHeight: metric("行の高さ", 28, 16, 56),
    wrapWidth: metric("折り返し幅", 840, 360, 1400, 10),
  },
  "見出し": {
    headingFont: font("var(--editor-body-font)", "本文と同じ"),
    headingForeground: color("文字色", "heading.foreground"),
    headingSize: metric("フォントサイズ", 18, 11, 40),
    headingHeight: metric("行の高さ", 28, 16, 72),
  },
  "引用": {
    quoteFont: font("var(--editor-body-font)", "本文と同じ"),
    quoteForeground: color("文字色", "quote.foreground"),
    quoteBackground: color("背景色", "quote.background"),
    quoteBorder: color("引用線の色", "quote.border"),
    quoteHeight: metric("行の高さ", 24, 16, 56),
  },
  "コードブロック": {
    codeFont: font("var(--editor-system-mono)", "システム等幅フォント"),
    codeForeground: color("文字色", "codeBlock.foreground"),
    codeBackground: color("背景色", "codeBlock.background"),
    codeHeight: metric("行の高さ", 22, 16, 56),
  },
};

const allFields: Record<string, SettingField> = Object.assign({}, ...Object.values(groups));
// 文字組みの設定項目（テーマに含めない）。
export const typography = Object.fromEntries(Object.entries(allFields).filter(([, field]) => field.type !== "color")) as Record<string, NumberField | TextField>;

export function fontCss(theme: Theme, key: string, override?: string) {
  const families = (theme.fonts?.[key as FontKey] ?? []).map(name => genericFonts.has(name) ? name : JSON.stringify(name));
  if (override) families.unshift(JSON.stringify(override));
  return [...families, (typography[key] as TextField).fallback].join(", ");
}

export function normalizedTypography(key: string, value: unknown): string | number {
  const field = typography[key]!;
  if (field.type === "text") return typeof value === "string" ? value.trim().slice(0, 120) : "";
  if (typeof value !== "number" || !Number.isFinite(value)) return field.value;
  return Math.max(field.min, Math.min(field.max, Math.round(value)));
}

export const defaultSettings: Readonly<Settings> = Object.freeze({
  colorTheme: "paper",
  colorCustomizations: {},
  shapeCustomizations: {},
  ...Object.fromEntries(Object.keys(typography).map(key => [key, normalizedTypography(key, undefined)])),
});

function readCustomizations<V>(input: unknown, themeIds: string[], valid: (key: string, value: unknown) => boolean) {
  const result: Record<string, V> = {};
  if (!isObject(input)) return result;
  for (const [id, values] of Object.entries(input)) {
    if (!themeIds.includes(id) || !isObject(values)) continue;
    const clean = Object.fromEntries(Object.entries(values).filter(([key, value]) => valid(key, value)));
    if (Object.keys(clean).length) result[id] = clean as V;
  }
  return result;
}

// 保存された設定を読み取る。存在しないテーマを指していれば既定値に戻す。
export function readSettings(saved: any, themeIds: string[], prefersDark = false): Settings {
  let colorTheme = saved?.colorTheme;
  let fallback = defaultSettings.colorTheme;
  if (saved?.autoDetectColorScheme === true) {
    colorTheme = prefersDark ? saved.preferredDarkColorTheme : saved.preferredLightColorTheme;
    fallback = fallbackThemes[prefersDark ? "dark" : "light"];
  }
  return {
    colorTheme: themeIds.includes(colorTheme) ? colorTheme : fallback,
    colorCustomizations: readCustomizations<ColorCustomizations>(saved?.colorCustomizations, themeIds,
      (key, value) => Object.hasOwn(colorVariables, key) && isColor(value)),
    shapeCustomizations: readCustomizations<ShapeCustomizations>(saved?.shapeCustomizations, themeIds, validShape),
    ...Object.fromEntries(Object.keys(typography).map(key => [key, normalizedTypography(key, saved?.[key])])),
  };
}

// 読み込んだテーマを削除する。そのテーマを指す設定は同じ type の組み込みテーマに戻す。
// 元に戻すための情報も返す。
export function removeUserTheme(userThemes: UserTheme[], settings: Settings, id: string, type: ThemeType) {
  const index = userThemes.findIndex(item => item.id === id);
  if (index < 0) return null;
  const wasSelected = settings.colorTheme === id;
  const next = { ...settings, colorCustomizations: { ...settings.colorCustomizations },
    shapeCustomizations: { ...settings.shapeCustomizations } };
  if (wasSelected) next.colorTheme = fallbackThemes[type];
  const customizations = next.colorCustomizations[id];
  const shapeCustomizations = next.shapeCustomizations[id];
  delete next.colorCustomizations[id];
  delete next.shapeCustomizations[id];
  return {
    userThemes: userThemes.filter(item => item.id !== id),
    settings: next,
    removed: { item: userThemes[index]!, index, wasSelected, customizations, shapeCustomizations },
  };
}

export function restoreUserTheme(userThemes: UserTheme[], settings: Settings, removed: RemovedUserTheme) {
  if (userThemes.some(item => item.id === removed.item.id)) return { userThemes, settings };
  const themes = [...userThemes];
  themes.splice(Math.min(removed.index, themes.length), 0, removed.item);
  const next = { ...settings, colorCustomizations: { ...settings.colorCustomizations },
    shapeCustomizations: { ...settings.shapeCustomizations } };
  if (removed.wasSelected) next.colorTheme = removed.item.id;
  if (removed.customizations) next.colorCustomizations[removed.item.id] = removed.customizations;
  if (removed.shapeCustomizations) next.shapeCustomizations[removed.item.id] = removed.shapeCustomizations;
  return { userThemes: themes, settings: next };
}

// ---- 旧設定（配色プリセット方式）からの移行 ----

const legacyColors: Record<string, string> = {
  background: "background", text: "foreground", accent: "accent", headingText: "heading.foreground",
  quoteText: "quote.foreground", quoteBackground: "quote.background", quoteBar: "quote.border",
  codeText: "codeBlock.foreground", codeBackground: "codeBlock.background",
};

// narrative-editor-settings-v2（v1）の内容を新しい設定にする。
// 「システム」は移行時の外観に対応するテーマに固定する。
// 個別に指定していた色は、そのテーマの配色カスタマイズにする。
export function migrateLegacySettings(old: any, prefersDark = false): Settings | null {
  if (!isObject(old)) return null;
  const preset: string = builtinThemeIds.includes(old.preset) ? old.preset : "system";
  const colors: Record<string, string> = {};
  for (const [legacy, key] of Object.entries(legacyColors)) {
    if (typeof old[legacy] === "string" && /^#[0-9a-f]{6}$/i.test(old[legacy])) colors[key] = old[legacy];
  }
  const targets = preset === "system" ? ["paper", "midnight"] : [preset];
  const settings: Settings = {
    ...defaultSettings,
    colorTheme: preset === "system" ? fallbackThemes[prefersDark ? "dark" : "light"] : preset,
    colorCustomizations: Object.keys(colors).length
      ? Object.fromEntries(targets.map(id => [id, { ...colors }])) : {},
  };
  for (const key of Object.keys(typography)) {
    settings[key] = normalizedTypography(key, old[key]);
  }
  return settings;
}
