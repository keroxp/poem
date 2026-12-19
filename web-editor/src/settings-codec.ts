// 外部設定ファイル(settings.json / themes/*.json / keybindings.json / notation-rules.json)の
// 解析・検証・直列化を行う純粋モジュール。DOM に依存しないため Node でテストできる。
import type { Rule } from "./notation-findings.ts";
import { maxRuleLength, maxRules, ruleProblem } from "./notation-rules.ts";
import type { Overrides } from "./keybindings.ts";
import { assignable, canonical, commands, dropDuplicates, isMac, readOverrides, reservedKeys } from "./keybindings.ts";
import type { Settings, UserTheme } from "./theme.ts";
import { colorVariables, isColor, parseTheme, readSettings, shapeFields, typography } from "./theme.ts";
import type { SettingsFileStatus, SettingsThemeEntry, SettingsThemeStatus } from "./types.ts";
import type { SlideshowConfig, WallpaperLayout } from "./window-view.ts";
import { defaultSlideshow, intervalBounds, normalizeLayout, normalizeSlideshow } from "./window-view.ts";

export const maxThemeFileSize = 256 * 1024;
export const maxThemeCount = 50;

export interface WindowBackgroundConfig {
  transparency: number;
  fade: { easing: "ease" | "ease-in-out"; duration: number };
}

export interface WallpaperSettingsConfig {
  enabled: boolean;
  layouts: Record<string, WallpaperLayout>;
  slideshow: SlideshowConfig;
}

export interface CombinedSettingsData {
  editor: Settings;
  window: WindowBackgroundConfig;
  wallpaper: WallpaperSettingsConfig;
}

export const defaultWindowBackground: WindowBackgroundConfig = {
  transparency: 20,
  fade: { easing: "ease", duration: 400 },
};

export const defaultWallpaperSettings: WallpaperSettingsConfig = {
  enabled: true,
  layouts: {},
  slideshow: { ...defaultSlideshow },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function uniqueName(base: string, used: Set<string>): string {
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base} (${n})`;
    if (!used.has(candidate)) return candidate;
  }
}

/** themes/*.json の一覧を検証し、有効なユーザーテーマと各ファイルの検証結果を返す。 */
export function parseThemeFiles(entries: SettingsThemeEntry[], builtinNames: string[]): {
  userThemes: UserTheme[];
  statuses: Record<string, SettingsThemeStatus>;
} {
  const usedNames = new Set(builtinNames);
  const userThemes: UserTheme[] = [];
  const statuses: Record<string, SettingsThemeStatus> = {};

  for (const entry of entries.slice(0, maxThemeCount)) {
    if (entry.size > maxThemeFileSize) {
      statuses[entry.file] = {
        ok: false,
        id: entry.id,
        problems: ["ファイルが大きすぎます（256KBまで）"],
      };
      continue;
    }
    const fallbackName = entry.file.replace(/\.json$/i, "");
    try {
      const parsed = parseTheme(entry.text);
      const baseName = parsed.name || fallbackName;
      const name = uniqueName(baseName, usedNames);
      usedNames.add(name);
      userThemes.push({ id: entry.id, name, source: entry.text });
      statuses[entry.file] = { ok: true, id: entry.id, problems: [] };
    } catch (error) {
      const problems: string[] = Array.isArray((error as { problems?: unknown }).problems)
        ? (error as { problems: string[] }).problems
        : ["テーマを読み取れません"];
      statuses[entry.file] = {
        ok: false,
        id: entry.id,
        problems: problems.slice(0, 6),
      };
    }
  }
  return { userThemes, statuses };
}

/** settings.json を解析・検証する。構文エラー時は value: null を返す。 */
export function parseSettingsFile(text: string, validThemeIds: string[]): {
  value: CombinedSettingsData | null;
  status: SettingsFileStatus;
} {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return {
      value: null,
      status: { ok: false, problems: [`JSONとして読み取れません: ${(error as Error).message}`] },
    };
  }
  if (!isRecord(raw)) {
    return { value: null, status: { ok: false, problems: ["トップレベルはオブジェクトにしてください"] } };
  }

  const problems: string[] = [];
  const allowedTop = new Set(["version", "editor", "window", "wallpaper"]);
  for (const key of Object.keys(raw)) {
    if (!allowedTop.has(key)) problems.push(`${key}: 未対応のキーです`);
  }
  if (raw.version !== undefined && raw.version !== 1) {
    problems.push("version: 1 を指定してください");
  }

  // ---- editor ----
  const rawEditor = raw.editor;
  if (rawEditor !== undefined && !isRecord(rawEditor)) {
    problems.push("editor: オブジェクトで指定してください");
  }
  const editorObj = isRecord(rawEditor) ? rawEditor : {};
  const allowedEditor = new Set(["colorTheme", "colorCustomizations", "shapeCustomizations", ...Object.keys(typography)]);
  for (const key of Object.keys(editorObj)) {
    if (!allowedEditor.has(key)) problems.push(`editor.${key}: 未対応のキーです`);
  }
  if (editorObj.colorTheme !== undefined) {
    if (typeof editorObj.colorTheme !== "string" || !validThemeIds.includes(editorObj.colorTheme)) {
      problems.push(`editor.colorTheme: 存在しないテーマ ID です (${String(editorObj.colorTheme)})`);
    }
  }
  if (editorObj.colorCustomizations !== undefined) {
    if (!isRecord(editorObj.colorCustomizations)) {
      problems.push("editor.colorCustomizations: オブジェクトで指定してください");
    } else {
      for (const [themeId, map] of Object.entries(editorObj.colorCustomizations)) {
        if (!validThemeIds.includes(themeId)) {
          problems.push(`editor.colorCustomizations.${themeId}: 存在しないテーマ ID です`);
        }
        if (!isRecord(map)) {
          problems.push(`editor.colorCustomizations.${themeId}: オブジェクトで指定してください`);
          continue;
        }
        for (const [colorKey, colorVal] of Object.entries(map)) {
          if (!(colorKey in colorVariables)) {
            problems.push(`editor.colorCustomizations.${themeId}.${colorKey}: 未対応の色キーです`);
          } else if (!isColor(colorVal)) {
            problems.push(`editor.colorCustomizations.${themeId}.${colorKey}: #rrggbb などの色で指定してください`);
          }
        }
      }
    }
  }
  if (editorObj.shapeCustomizations !== undefined) {
    if (!isRecord(editorObj.shapeCustomizations)) {
      problems.push("editor.shapeCustomizations: オブジェクトで指定してください");
    } else {
      for (const [themeId, map] of Object.entries(editorObj.shapeCustomizations)) {
        if (!validThemeIds.includes(themeId)) {
          problems.push(`editor.shapeCustomizations.${themeId}: 存在しないテーマ ID です`);
        }
        if (!isRecord(map)) {
          problems.push(`editor.shapeCustomizations.${themeId}: オブジェクトで指定してください`);
          continue;
        }
        for (const [shapeKey, shapeVal] of Object.entries(map)) {
          const field = shapeFields[shapeKey];
          if (!field) {
            problems.push(`editor.shapeCustomizations.${themeId}.${shapeKey}: 未対応の形状キーです`);
          } else if (typeof shapeVal !== "number" || !Number.isInteger(shapeVal) || shapeVal < field.min || shapeVal > field.max) {
            problems.push(`editor.shapeCustomizations.${themeId}.${shapeKey}: ${field.min}〜${field.max} の整数で指定してください`);
          }
        }
      }
    }
  }
  for (const [key, field] of Object.entries(typography)) {
    const val = editorObj[key];
    if (val === undefined) continue;
    if (field.type === "number") {
      if (typeof val !== "number" || !Number.isFinite(val) || val < field.min || val > field.max) {
        problems.push(`editor.${key}: ${field.min}〜${field.max} の数値で指定してください`);
      }
    } else if (typeof val !== "string") {
      problems.push(`editor.${key}: 文字列で指定してください`);
    }
  }
  const editor = readSettings(editorObj, validThemeIds);

  // ---- window ----
  const rawWindow = raw.window;
  if (rawWindow !== undefined && !isRecord(rawWindow)) {
    problems.push("window: オブジェクトで指定してください");
  }
  const winObj = isRecord(rawWindow) ? rawWindow : {};
  let transparency = defaultWindowBackground.transparency;
  let easing: "ease" | "ease-in-out" = defaultWindowBackground.fade.easing;
  let duration = defaultWindowBackground.fade.duration;
  for (const key of Object.keys(winObj)) {
    if (key !== "transparency" && key !== "fade") problems.push(`window.${key}: 未対応のキーです`);
  }
  if (winObj.transparency !== undefined) {
    if (typeof winObj.transparency !== "number" || !Number.isFinite(winObj.transparency) || winObj.transparency < 0 || winObj.transparency > 100) {
      problems.push("window.transparency: 0〜100 の数値で指定してください");
    } else {
      transparency = Math.round(winObj.transparency);
    }
  }
  if (winObj.fade !== undefined) {
    if (!isRecord(winObj.fade)) {
      problems.push("window.fade: オブジェクトで指定してください");
    } else {
      for (const key of Object.keys(winObj.fade)) {
        if (key !== "easing" && key !== "duration") problems.push(`window.fade.${key}: 未対応のキーです`);
      }
      if (winObj.fade.easing !== undefined) {
        if (winObj.fade.easing === "ease" || winObj.fade.easing === "ease-in-out") easing = winObj.fade.easing;
        else problems.push("window.fade.easing: \"ease\" または \"ease-in-out\" を指定してください");
      }
      if (winObj.fade.duration !== undefined) {
        if (typeof winObj.fade.duration !== "number" || !Number.isFinite(winObj.fade.duration) || winObj.fade.duration < 100 || winObj.fade.duration > 2000) {
          problems.push("window.fade.duration: 100〜2000 の数値で指定してください");
        } else {
          duration = Math.max(100, Math.min(2000, Math.round(winObj.fade.duration / 100) * 100));
        }
      }
    }
  }

  // ---- wallpaper ----
  const rawWallpaper = raw.wallpaper;
  if (rawWallpaper !== undefined && !isRecord(rawWallpaper)) {
    problems.push("wallpaper: オブジェクトで指定してください");
  }
  const wpObj = isRecord(rawWallpaper) ? rawWallpaper : {};
  for (const key of Object.keys(wpObj)) {
    if (key !== "enabled" && key !== "layouts" && key !== "slideshow") problems.push(`wallpaper.${key}: 未対応のキーです`);
  }
  let enabled = defaultWallpaperSettings.enabled;
  if (wpObj.enabled !== undefined) {
    if (typeof wpObj.enabled === "boolean") enabled = wpObj.enabled;
    else problems.push("wallpaper.enabled: 真偽値で指定してください");
  }
  const layouts: Record<string, WallpaperLayout> = {};
  if (wpObj.layouts !== undefined) {
    if (!isRecord(wpObj.layouts)) {
      problems.push("wallpaper.layouts: オブジェクトで指定してください");
    } else {
      for (const [id, layout] of Object.entries(wpObj.layouts)) {
        if (!isRecord(layout)) {
          problems.push(`wallpaper.layouts.${id}: オブジェクトで指定してください`);
        } else {
          for (const key of Object.keys(layout)) {
            if (key !== "fit" && key !== "x" && key !== "y") problems.push(`wallpaper.layouts.${id}.${key}: 未対応のキーです`);
          }
          if (layout.fit !== undefined && layout.fit !== "cover" && layout.fit !== "contain") {
            problems.push(`wallpaper.layouts.${id}.fit: "cover" または "contain" を指定してください`);
          }
          if (layout.x !== undefined && (typeof layout.x !== "number" || !Number.isFinite(layout.x) || layout.x < 0 || layout.x > 100)) {
            problems.push(`wallpaper.layouts.${id}.x: 0〜100 の数値で指定してください`);
          }
          if (layout.y !== undefined && (typeof layout.y !== "number" || !Number.isFinite(layout.y) || layout.y < 0 || layout.y > 100)) {
            problems.push(`wallpaper.layouts.${id}.y: 0〜100 の数値で指定してください`);
          }
        }
        layouts[id] = normalizeLayout(layout);
      }
    }
  }
  if (wpObj.slideshow !== undefined) {
    if (!isRecord(wpObj.slideshow)) {
      problems.push("wallpaper.slideshow: オブジェクトで指定してください");
    } else {
      const ss = wpObj.slideshow;
      for (const key of Object.keys(ss)) {
        if (!["enabled", "interval", "unit", "order"].includes(key)) {
          problems.push(`wallpaper.slideshow.${key}: 未対応のキーです`);
        }
      }
      if (ss.enabled !== undefined && typeof ss.enabled !== "boolean") {
        problems.push("wallpaper.slideshow.enabled: 真偽値で指定してください");
      }
      if (ss.unit !== undefined && ss.unit !== "seconds" && ss.unit !== "minutes") {
        problems.push("wallpaper.slideshow.unit: \"seconds\" または \"minutes\" を指定してください");
      }
      const unit = ss.unit === "seconds" ? "seconds" : "minutes";
      const bounds = intervalBounds(unit);
      if (ss.interval !== undefined && (typeof ss.interval !== "number" || !Number.isFinite(ss.interval) || ss.interval < bounds.min || ss.interval > bounds.max)) {
        problems.push(`wallpaper.slideshow.interval: ${bounds.min}〜${bounds.max} の数値で指定してください`);
      }
      if (ss.order !== undefined && ss.order !== "sequential" && ss.order !== "random") {
        problems.push("wallpaper.slideshow.order: \"sequential\" または \"random\" を指定してください");
      }
    }
  }
  const slideshow = normalizeSlideshow(wpObj.slideshow ?? null);

  return {
    value: {
      editor,
      window: { transparency, fade: { easing, duration } },
      wallpaper: { enabled, layouts, slideshow },
    },
    status: { ok: problems.length === 0, problems: problems.slice(0, 10) },
  };
}

/** keybindings.json を解析・検証する。構文エラー時は value: null を返す。 */
export function parseKeybindingsFile(text: string, mac = isMac()): {
  value: Overrides | null;
  status: SettingsFileStatus;
} {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return {
      value: null,
      status: { ok: false, problems: [`JSONとして読み取れません: ${(error as Error).message}`] },
    };
  }
  if (!isRecord(raw)) {
    return { value: null, status: { ok: false, problems: ["トップレベルはオブジェクトにしてください"] } };
  }

  const known = new Set(commands.map(c => c.id));
  const reserved = new Set(reservedKeys.map(k => canonical(k, mac)));
  const problems: string[] = [];

  for (const [id, keys] of Object.entries(raw)) {
    if (!known.has(id)) {
      problems.push(`${id}: 存在しないコマンド ID です`);
      continue;
    }
    if (!Array.isArray(keys)) {
      problems.push(`${id}: キーの配列で指定してください`);
      continue;
    }
    for (const key of keys) {
      if (typeof key !== "string" || !key.trim()) {
        problems.push(`${id}: 空でない文字列で指定してください`);
      } else if (!assignable(key)) {
        problems.push(`${id}: "${key}" はショートカットとして割り当てできません`);
      } else if (reserved.has(canonical(key, mac))) {
        problems.push(`${id}: "${key}" は予約キーのため割り当てできません`);
      }
    }
  }

  const overrides = dropDuplicates(readOverrides(raw, mac), mac);
  return {
    value: overrides,
    status: { ok: problems.length === 0, problems: problems.slice(0, 10) },
  };
}

/** notation-rules.json を解析・検証する。構文エラー時は value: null を返す。 */
export function parseNotationRulesFile(text: string): {
  value: Rule[] | null;
  status: SettingsFileStatus;
} {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return {
      value: null,
      status: { ok: false, problems: [`JSONとして読み取れません: ${(error as Error).message}`] },
    };
  }

  const problems: string[] = [];
  let list: unknown;
  if (Array.isArray(raw)) {
    list = raw;
  } else if (isRecord(raw)) {
    if (raw.version !== undefined && raw.version !== 1) problems.push("version: 1 を指定してください");
    list = raw.rules;
  }
  if (!Array.isArray(list)) {
    return {
      value: null,
      status: { ok: false, problems: ["rules 配列（またはトップレベル配列）で指定してください"] },
    };
  }
  if (list.length > maxRules) {
    problems.push(`rules: 上限 ${maxRules} 件を超えています（先頭 ${maxRules} 件のみ適用）`);
  }

  const byActual = new Map<string, Rule>();
  for (let i = 0; i < Math.min(list.length, maxRules); i++) {
    const item = list[i];
    if (!isRecord(item) || typeof item.actual !== "string" || typeof item.replacement !== "string") {
      problems.push(`rules[${i}]: { "actual": string, "replacement": string } 形式で指定してください`);
      continue;
    }
    const actual = item.actual.trim();
    const replacement = item.replacement.trim();
    const problem = ruleProblem(actual, replacement);
    if (problem) {
      problems.push(`rules[${i}]: ${problem} (最大${maxRuleLength}文字)`);
      continue;
    }
    byActual.delete(actual);
    byActual.set(actual, { actual, replacement });
  }

  return {
    value: [...byActual.values()],
    status: { ok: problems.length === 0, problems: problems.slice(0, 10) },
  };
}

export function serializeSettingsFile(data: CombinedSettingsData): string {
  return JSON.stringify({
    version: 1,
    editor: data.editor,
    window: data.window,
    wallpaper: data.wallpaper,
  }, null, 2);
}

export function serializeKeybindingsFile(overrides: Overrides): string {
  return JSON.stringify(overrides, null, 2);
}

export function serializeNotationRulesFile(rules: Rule[]): string {
  return JSON.stringify({ version: 1, rules }, null, 2);
}
