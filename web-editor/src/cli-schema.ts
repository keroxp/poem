// Poem CLI の仕様スキーマ生成（Single Source of Truth）と入力検証。
// theme.ts / keybindings.ts / notation-rules.ts / window-view.ts の定義から直接生成するため、
// 実装と CLI の `poem schema` 出力が乖離しない。
import { commands, reservedKeys } from "./keybindings.ts";
import { maxRuleLength, maxRules } from "./notation-rules.ts";
import { minRatio, maxRatio, sides, toolHomes, toolNames, type Side, type ToolName } from "./tool-layout.ts";
import {
  baseColorKeys, builtinThemeIds, colorVariables, decorationTargets, derivedColors,
  isColor, shapeFields, typography,
} from "./theme.ts";
import { defaultSlideshow, intervalBounds, wallpaperExtensions, type SlideshowConfig, type WallpaperLayout } from "./window-view.ts";

export interface WindowBackgroundConfig {
  transparency: number;
  fade: { easing: "ease" | "ease-in-out"; duration: number };
}

export interface WallpaperSettingsConfig {
  enabled: boolean;
  layouts: Record<string, WallpaperLayout>;
  slideshow: SlideshowConfig;
}

export const defaultWindowBackground: WindowBackgroundConfig = {
  transparency: 20,
  fade: { easing: "ease", duration: 400 },
};

export const panelSizeBounds = {
  left: { min: 160, max: 480 },
  right: { min: 160, max: 480 },
  bottom: { min: 80, max: 520 },
} as const;

export interface LayoutSettingsConfig {
  panels: {
    left: { open: boolean; width: number | null };
    right: { open: boolean; width: number | null };
    bottom: { open: boolean; height: number | null };
    formatBar: boolean;
  };
  tools: {
    library: Side;
    outline: Side;
    notation: Side;
    splits: Record<Side, number>;
    collapsed: Record<ToolName, boolean>;
  };
}

export const defaultWallpaperSettings: WallpaperSettingsConfig = {
  enabled: true,
  layouts: {},
  slideshow: { ...defaultSlideshow },
};

/** `poem schema` が出力する仕様書 JSON をコード内の定義から直接組み立てる。 */
export function buildCliSchema(builtinThemeMeta?: { id: string; name: string; type: string }[]) {
  const typographySchema: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(typography)) {
    typographySchema[key] = field.type === "number"
      ? { type: "integer", default: field.value, min: field.min, max: field.max, step: field.step, label: field.label }
      : { type: "string", default: "", placeholder: field.placeholder, label: field.label };
  }

  const shapeSchema: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(shapeFields)) {
    shapeSchema[key] = { type: "integer", default: field.value, min: field.min, max: field.max, label: field.label };
  }

  return {
    version: 1,
    scope: "settings-only (Notes/*.poem は対象外)",
    settings: {
      editor: {
        colorTheme: {
          type: "string",
          default: "paper",
          builtinIds: builtinThemeIds,
          description: "組み込みテーマ ID または読み込み済みユーザーテーマ ID",
        },
        colorCustomizations: {
          type: "Record<themeId, Record<colorKey, color>>",
          colorKeys: Object.keys(colorVariables),
          colorFormat: "#rgb | #rgba | #rrggbb | #rrggbbaa | transparent",
        },
        shapeCustomizations: {
          type: "Record<themeId, Record<shapeKey, integer>>",
          shapeFields: shapeSchema,
        },
        typography: typographySchema,
      },
      window: {
        transparency: { type: "integer", default: 20, min: 0, max: 100, unit: "%" },
        fade: {
          easing: { type: "enum", values: ["ease", "ease-in-out"], default: "ease" },
          duration: { type: "integer", default: 400, min: 100, max: 2000, step: 100, unit: "ms" },
        },
      },
      wallpaper: {
        supportedExtensions: [...wallpaperExtensions],
        enabled: { type: "boolean", default: true },
        layouts: {
          type: "Record<wallpaperId, { fit, x, y }>",
          fit: ["cover", "contain"],
          x: { type: "integer", min: 0, max: 100, default: 50 },
          y: { type: "integer", min: 0, max: 100, default: 50 },
        },
        slideshow: {
          enabled: { type: "boolean", default: false },
          unit: { type: "enum", values: ["seconds", "minutes"], default: "minutes" },
          interval: {
            seconds: intervalBounds("seconds"),
            minutes: intervalBounds("minutes"),
            default: defaultSlideshow.interval,
          },
          order: { type: "enum", values: ["sequential", "random"], default: "sequential" },
        },
      },
      layout: {
        panels: {
          left: { open: { type: "boolean", default: true }, width: { type: "integer|null", ...panelSizeBounds.left, unit: "px" } },
          right: { open: { type: "boolean", default: false }, width: { type: "integer|null", ...panelSizeBounds.right, unit: "px" } },
          bottom: { open: { type: "boolean", default: false }, height: { type: "integer|null", ...panelSizeBounds.bottom, unit: "px" } },
          formatBar: { type: "boolean", default: true },
        },
        tools: {
          library: { type: "enum", values: sides, default: toolHomes.library },
          outline: { type: "enum", values: sides, default: toolHomes.outline },
          notation: { type: "enum", values: sides, default: toolHomes.notation },
          splits: { type: "Record<left|right|bottom, number>", min: minRatio, max: maxRatio, default: 0.5 },
          collapsed: { type: "Record<library|outline|notation, boolean>", default: false },
        },
      },
    },
    themeJson: {
      format: "poem-theme",
      version: 1,
      maxBytes: 256 * 1024,
      maxUserThemes: 50,
      requiredKeys: ["format", "version", "type"],
      types: ["light", "dark"],
      baseColorKeys,
      derivedColorKeys: Object.keys(derivedColors),
      shapeFields: shapeSchema,
      fontKeys: ["bodyFont", "headingFont", "quoteFont", "codeFont"],
      decorationTargets: Object.keys(decorationTargets),
      decorationProperties: {
        common: ["color", "backgroundColor", "textDecorationColor", "fontWeight", "fontStyle", "textDecorationLine", "textDecorationStyle", "fontFamily"],
        inlineCodeOnly: ["borderRadius (0..16)"],
        emphasisOnly: ["textEmphasisStyle", "textEmphasisColor"],
      },
      builtinThemes: builtinThemeMeta ?? builtinThemeIds.map(id => ({ id })),
    },
    keybindings: {
      format: "CodeMirror key notation (例: Mod-Shift-e, Alt-ArrowUp, Mod-\\). Mod は macOS で Cmd、他で Ctrl。",
      reservedKeys,
      commands: commands.map(c => ({ id: c.id, group: c.group, label: c.label, defaultKeys: c.keys })),
    },
    notationRules: {
      maxRules,
      maxRuleLength,
      constraints: [
        "actual・replacement ともに 1〜64 文字、改行禁止、文字化け(U+FFFD)禁止",
        "replacement に actual を部分文字列として含めてはならない（例: サーバ -> サーバー は不可）",
      ],
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

const forbiddenObjectKeys = new Set(["__proto__", "constructor", "prototype"]);

/** `settings apply` / `settings set` の入力パッチを厳格に検証する。 */
export function validateSettingsPatch(
  patch: unknown,
  validThemeIds: string[],
  currentSlideshowUnit: "seconds" | "minutes" = "minutes",
): string[] {
  if (!isRecord(patch)) return ["設定パッチはオブジェクトで指定してください"];
  const problems: string[] = [];
  for (const key of Object.keys(patch)) {
    if (key !== "editor" && key !== "window" && key !== "wallpaper" && key !== "layout") {
      problems.push(`${key}: 未対応のトップレベルキーです (editor / window / wallpaper / layout)`);
    }
  }

  if (patch.editor !== undefined) {
    if (!isRecord(patch.editor)) {
      problems.push("editor: オブジェクトで指定してください");
    } else {
      const allowed = new Set(["colorTheme", "colorCustomizations", "shapeCustomizations", ...Object.keys(typography)]);
      for (const [key, value] of Object.entries(patch.editor)) {
        if (!allowed.has(key)) {
          problems.push(`editor.${key}: 未対応のキーです`);
          continue;
        }
        if (key === "colorTheme") {
          if (typeof value !== "string" || !validThemeIds.includes(value)) {
            problems.push(`editor.colorTheme: 存在しないテーマ ID です (${String(value)})`);
          }
        } else if (key === "colorCustomizations") {
          if (!isRecord(value)) {
            problems.push("editor.colorCustomizations: オブジェクトで指定してください");
          } else {
            for (const [themeId, map] of Object.entries(value)) {
              if (!validThemeIds.includes(themeId)) problems.push(`editor.colorCustomizations.${themeId}: 存在しないテーマ ID です`);
              if (map === null) continue;
              if (!isRecord(map)) {
                problems.push(`editor.colorCustomizations.${themeId}: オブジェクトまたは null で指定してください`);
                continue;
              }
              for (const [ck, cv] of Object.entries(map)) {
                if (!Object.hasOwn(colorVariables, ck)) problems.push(`editor.colorCustomizations.${themeId}.${ck}: 未対応の色キーです`);
                else if (cv !== null && !isColor(cv)) problems.push(`editor.colorCustomizations.${themeId}.${ck}: #rrggbb などの色または null で指定してください`);
              }
            }
          }
        } else if (key === "shapeCustomizations") {
          if (!isRecord(value)) {
            problems.push("editor.shapeCustomizations: オブジェクトで指定してください");
          } else {
            for (const [themeId, map] of Object.entries(value)) {
              if (!validThemeIds.includes(themeId)) problems.push(`editor.shapeCustomizations.${themeId}: 存在しないテーマ ID です`);
              if (map === null) continue;
              if (!isRecord(map)) {
                problems.push(`editor.shapeCustomizations.${themeId}: オブジェクトまたは null で指定してください`);
                continue;
              }
              for (const [sk, sv] of Object.entries(map)) {
                const field = Object.hasOwn(shapeFields, sk) ? shapeFields[sk] : undefined;
                if (!field) problems.push(`editor.shapeCustomizations.${themeId}.${sk}: 未対応の形状キーです`);
                else if (sv !== null && (typeof sv !== "number" || !Number.isInteger(sv) || sv < field.min || sv > field.max)) {
                  problems.push(`editor.shapeCustomizations.${themeId}.${sk}: ${field.min}〜${field.max} の整数または null で指定してください`);
                }
              }
            }
          }
        } else {
          const field = typography[key]!;
          if (field.type === "number") {
            if (typeof value !== "number" || !Number.isFinite(value) || value < field.min || value > field.max) {
              problems.push(`editor.${key}: ${field.min}〜${field.max} の数値で指定してください`);
            }
          } else if (typeof value !== "string") {
            problems.push(`editor.${key}: 文字列で指定してください`);
          }
        }
      }
    }
  }

  if (patch.window !== undefined) {
    if (!isRecord(patch.window)) {
      problems.push("window: オブジェクトで指定してください");
    } else {
      for (const [key, value] of Object.entries(patch.window)) {
        if (key === "transparency") {
          if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 100) {
            problems.push("window.transparency: 0〜100 の数値で指定してください");
          }
        } else if (key === "fade") {
          if (!isRecord(value)) {
            problems.push("window.fade: オブジェクトで指定してください");
          } else {
            for (const [fk, fv] of Object.entries(value)) {
              if (fk === "easing") {
                if (fv !== "ease" && fv !== "ease-in-out") problems.push("window.fade.easing: \"ease\" または \"ease-in-out\" を指定してください");
              } else if (fk === "duration") {
                if (typeof fv !== "number" || !Number.isFinite(fv) || fv < 100 || fv > 2000) {
                  problems.push("window.fade.duration: 100〜2000 の数値で指定してください");
                }
              } else {
                problems.push(`window.fade.${fk}: 未対応のキーです`);
              }
            }
          }
        } else {
          problems.push(`window.${key}: 未対応のキーです`);
        }
      }
    }
  }

  if (patch.wallpaper !== undefined) {
    if (!isRecord(patch.wallpaper)) {
      problems.push("wallpaper: オブジェクトで指定してください");
    } else {
      for (const [key, value] of Object.entries(patch.wallpaper)) {
        if (key === "enabled") {
          if (typeof value !== "boolean") problems.push("wallpaper.enabled: 真偽値で指定してください");
        } else if (key === "layouts") {
          if (!isRecord(value)) {
            problems.push("wallpaper.layouts: オブジェクトで指定してください");
          } else {
            for (const [id, layout] of Object.entries(value)) {
              if (forbiddenObjectKeys.has(id)) {
                problems.push(`wallpaper.layouts.${id}: 使用できないキーです`);
                continue;
              }
              if (!isRecord(layout)) {
                problems.push(`wallpaper.layouts.${id}: オブジェクトで指定してください`);
                continue;
              }
              for (const [lk, lv] of Object.entries(layout)) {
                if (lk === "fit") {
                  if (lv !== "cover" && lv !== "contain") problems.push(`wallpaper.layouts.${id}.fit: "cover" または "contain" を指定してください`);
                } else if (lk === "x" || lk === "y") {
                  if (typeof lv !== "number" || !Number.isFinite(lv) || lv < 0 || lv > 100) {
                    problems.push(`wallpaper.layouts.${id}.${lk}: 0〜100 の数値で指定してください`);
                  }
                } else {
                  problems.push(`wallpaper.layouts.${id}.${lk}: 未対応のキーです`);
                }
              }
            }
          }
        } else if (key === "slideshow") {
          if (!isRecord(value)) {
            problems.push("wallpaper.slideshow: オブジェクトで指定してください");
          } else {
            const unit = value.unit === "seconds" || value.unit === "minutes" ? value.unit : currentSlideshowUnit;
            const bounds = intervalBounds(unit);
            for (const [sk, sv] of Object.entries(value)) {
              if (sk === "enabled") {
                if (typeof sv !== "boolean") problems.push("wallpaper.slideshow.enabled: 真偽値で指定してください");
              } else if (sk === "unit") {
                if (sv !== "seconds" && sv !== "minutes") problems.push("wallpaper.slideshow.unit: \"seconds\" または \"minutes\" を指定してください");
              } else if (sk === "interval") {
                if (typeof sv !== "number" || !Number.isFinite(sv) || sv < bounds.min || sv > bounds.max) {
                  problems.push(`wallpaper.slideshow.interval: ${bounds.min}〜${bounds.max} の数値で指定してください`);
                }
              } else if (sk === "order") {
                if (sv !== "sequential" && sv !== "random") problems.push("wallpaper.slideshow.order: \"sequential\" または \"random\" を指定してください");
              } else {
                problems.push(`wallpaper.slideshow.${sk}: 未対応のキーです`);
              }
            }
          }
        } else {
          problems.push(`wallpaper.${key}: 未対応のキーです`);
        }
      }
    }
  }

  if (patch.layout !== undefined) {
    if (!isRecord(patch.layout)) {
      problems.push("layout: オブジェクトで指定してください");
    } else {
      for (const [key, value] of Object.entries(patch.layout)) {
        if (key === "panels") {
          if (!isRecord(value)) {
            problems.push("layout.panels: オブジェクトで指定してください");
          } else {
            for (const [pk, pv] of Object.entries(value)) {
              if (pk === "formatBar") {
                if (typeof pv !== "boolean") problems.push("layout.panels.formatBar: 真偽値で指定してください");
              } else if (pk === "left" || pk === "right" || pk === "bottom") {
                if (!isRecord(pv)) {
                  problems.push(`layout.panels.${pk}: オブジェクトで指定してください`);
                } else {
                  const sizeKey = pk === "bottom" ? "height" : "width";
                  const bounds = panelSizeBounds[pk];
                  for (const [sk, sv] of Object.entries(pv)) {
                    if (sk === "open") {
                      if (typeof sv !== "boolean") problems.push(`layout.panels.${pk}.open: 真偽値で指定してください`);
                    } else if (sk === sizeKey) {
                      if (sv !== null && (typeof sv !== "number" || !Number.isFinite(sv) || sv < bounds.min || sv > bounds.max)) {
                        problems.push(`layout.panels.${pk}.${sizeKey}: ${bounds.min}〜${bounds.max} の数値または null で指定してください`);
                      }
                    } else {
                      problems.push(`layout.panels.${pk}.${sk}: 未対応のキーです`);
                    }
                  }
                }
              } else {
                problems.push(`layout.panels.${pk}: 未対応のキーです`);
              }
            }
          }
        } else if (key === "tools") {
          if (!isRecord(value)) {
            problems.push("layout.tools: オブジェクトで指定してください");
          } else {
            for (const [tk, tv] of Object.entries(value)) {
              if (toolNames.includes(tk as ToolName)) {
                if (typeof tv !== "string" || !sides.includes(tv as Side)) {
                  problems.push(`layout.tools.${tk}: "left" / "right" / "bottom" のいずれかを指定してください`);
                }
              } else if (tk === "splits") {
                if (!isRecord(tv)) {
                  problems.push("layout.tools.splits: オブジェクトで指定してください");
                } else {
                  for (const [sk, sv] of Object.entries(tv)) {
                    if (!sides.includes(sk as Side)) problems.push(`layout.tools.splits.${sk}: 未対応のサイドです`);
                    else if (typeof sv !== "number" || !Number.isFinite(sv) || sv < minRatio || sv > maxRatio) {
                      problems.push(`layout.tools.splits.${sk}: ${minRatio}〜${maxRatio} の数値で指定してください`);
                    }
                  }
                }
              } else if (tk === "collapsed") {
                if (!isRecord(tv)) {
                  problems.push("layout.tools.collapsed: オブジェクトで指定してください");
                } else {
                  for (const [ck, cv] of Object.entries(tv)) {
                    if (!toolNames.includes(ck as ToolName)) problems.push(`layout.tools.collapsed.${ck}: 未対応の道具名です`);
                    else if (typeof cv !== "boolean") problems.push(`layout.tools.collapsed.${ck}: 真偽値で指定してください`);
                  }
                }
              } else {
                problems.push(`layout.tools.${tk}: 未対応のキーです`);
              }
            }
          }
        } else {
          problems.push(`layout.${key}: 未対応のキーです`);
        }
      }
    }
  }

  return problems;
}
