import hostCss from "./specimen.css?raw";
import type { Entry } from "./entries.ts";
// Vite の ?worker&url で iframe 用の独立した JS を出力する。実行先は iframe の文書。
import previewUrl from "./preview.ts?worker&url";
import baseCss from "../style.css?raw";
import desktopCss from "../desktop.css?raw";
import listCss from "../list.css?raw";
import settingsCss from "../settings.css?raw";
import dialogCss from "../dialog.css?raw";
import uiCss from "../ui.css?raw";
import { builtinThemes } from "../builtin-themes.ts";
import {
  colorVariables,
  defaultSettings,
  fontCss,
  resolveColors,
  resolveShape,
  shapeDefaultsCss,
  shapeFields,
  themeCss,
  typography,
  validateTheme,
} from "../theme.ts";
import type { Theme } from "../theme.ts";
const sourceFiles: Record<string, string> = {
  "style.css": baseCss,
  "desktop.css": desktopCss,
  "list.css": listCss,
  "settings.css": settingsCss,
  "dialog.css": dialogCss,
  "ui.css": uiCss,
};
export const themes = Object.entries(builtinThemes).map(([id, data]) => ({ id, theme: validateTheme(data) }));
function typographyCss(theme: Theme) {
  return Object.entries(typography)
    .map(([key, field]) => {
      const name = "--editor-" + key.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());
      return `${name}:${field.type === "number" ? defaultSettings[key] + "px" : fontCss(theme, key, defaultSettings[key])};`;
    })
    .join("");
}

export function sourceExcerpt({ file, marker }: Entry["sources"][number]) {
  const raw = sourceFiles[file]!;
  const at = raw.indexOf(marker);
  const line = at < 0 ? 0 : raw.slice(0, at).split("\n").length;
  return {
    title: `web-editor/src/${file}:${line || "要確認"}`,
    code:
      at < 0
        ? `参照文字列：${marker}`
        : raw
            .slice(at)
            .split("\n")
            .slice(0, 23)
            .map((v, i) => `${line + i}  ${v}`)
            .join("\n"),
  };
}

const sizes = [
  ...uiCss.matchAll(
    /(--(?:icon-size|divider-width|divider-hit-size|bar-padding-inline|bar-height-[a-z]+|control-(?:size-[a-z]+|height-[a-z]+))):\s*(\d+px)/g,
  ),
].map(([, name, value]) => ({ name: name!, label: `${name}: ${value}` }));

function tokens(theme: Theme) {
  const resolved = resolveColors(theme);
  const shape = resolveShape(theme);
  const colors = Object.entries(colorVariables)
    .filter(([name]) => !name.includes("."))
    .map(([, name]) => ({ name, value: resolved[name] ?? "transparent" }));
  const shapes = Object.entries(shapeFields)
    .filter(([key]) => key !== "explorerSplitGap")
    .map(([key, field]) => ({
      name: field.css,
      label: `${field.css}: ${shape[key]}px（${theme.shape[key] === undefined ? "共通既定" : "テーマ"}）`,
    }));
  return { colors, shapes: [...shapes, ...sizes] };
}

export const themeTokens = new Map(themes.map(({ id, theme }) => [id, tokens(theme)]));
const styles = [shapeDefaultsCss(), ...Object.values(sourceFiles), hostCss].join("\n");

// 見本にはリポジトリ内の固定マークアップと検証済み組み込みテーマだけを渡す。
export function frameHtml(entry: Entry, themeId: string) {
  const { theme } = themes.find((item) => item.id === themeId)!;
  return `<!doctype html>
<html lang="ja" class="${entry.desktop === false ? "" : "desktop"}" data-sidebar-open="true" data-right-open="true" data-bottom-open="true" data-format-open="true">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>${styles}\n${themeCss(theme)}\n:root{${typographyCss(theme)}}</style></head>
<body class="catalog-host" data-entry="${entry.id}"><script type="module" src="${previewUrl}"></script></body></html>`;
}
