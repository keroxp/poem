// 起動中の Poem レンダラーで CLI からの設定操作リクエストを検証・実行するブリッジ。
import { validateSettingsPatch, type LayoutSettingsConfig } from "./cli-schema.ts";
import type { BackgroundSettings } from "./background.ts";
import { assignable, canonical, commands, isMac, keysFor, readOverrides, reservedKeys, type createBindings, type Overrides } from "./keybindings.ts";
import type { notationRules } from "./notation-config.ts";
import { maxRules, ruleProblem } from "./notation-rules.ts";
import type { ThemeSettings } from "./theme-settings.ts";
import type { CliRequest, CliResponse } from "./types.ts";
import type { WallpaperSettings } from "./wallpaper.ts";

export interface CliLayoutTarget {
  getState(): LayoutSettingsConfig;
  applyPatch(patch: Record<string, unknown>): void;
}

export interface CliBridgeTargets {
  theme: Pick<ThemeSettings, "getState" | "applyPatch" | "addThemeText" | "removeThemeById">;
  background: Pick<BackgroundSettings, "getState" | "applyPatch">;
  wallpaper: Pick<WallpaperSettings, "getState" | "applyPatch">;
  bindings: Pick<ReturnType<typeof createBindings>, "getOverrides" | "replaceOverrides">;
  notation: Pick<typeof notationRules, "rules" | "set">;
  layout?: CliLayoutTarget;
  builtinThemes: Record<string, unknown>;
}

const maxThemeSize = 256 * 1024;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function createCliBridge(targets: CliBridgeTargets, mac = isMac()) {
  const knownCommands = new Set(commands.map(c => c.id));
  const reservedSet = new Set(reservedKeys.map(k => canonical(k, mac)));

  function currentSettings() {
    return {
      editor: targets.theme.getState().settings,
      window: targets.background.getState(),
      wallpaper: targets.wallpaper.getState(),
      ...(targets.layout ? { layout: targets.layout.getState() } : {}),
    };
  }

  return function handleCliRequest(request: CliRequest): CliResponse {
    const args = isRecord(request.args) ? request.args : {};

    switch (request.command) {
      case "settings.get":
        return { ok: true, result: currentSettings() };

      case "settings.apply": {
        const patch = args.patch;
        const validIds = targets.theme.getState().themes.map(t => t.id);
        const currentUnit = targets.wallpaper.getState().slideshow.unit;
        const problems = validateSettingsPatch(patch, validIds, currentUnit);
        if (problems.length) return { ok: false, error: "設定の検証に失敗しました", problems };
        const obj = patch as Record<string, unknown>;
        if (obj.editor) targets.theme.applyPatch(obj.editor as Record<string, unknown>);
        if (obj.window) targets.background.applyPatch(obj.window as Record<string, unknown>);
        if (obj.wallpaper) targets.wallpaper.applyPatch(obj.wallpaper as Record<string, unknown>);
        if (obj.layout && targets.layout) targets.layout.applyPatch(obj.layout as Record<string, unknown>);
        return { ok: true, result: currentSettings() };
      }

      case "theme.list": {
        const { settings, themes } = targets.theme.getState();
        return {
          ok: true,
          result: {
            active: settings.colorTheme,
            themes: themes.map(t => ({ id: t.id, name: t.name, type: t.type, builtin: t.builtin })),
          },
        };
      }

      case "theme.get": {
        const id = String(args.id ?? "");
        if (Object.hasOwn(targets.builtinThemes, id)) {
          return { ok: true, result: { id, builtin: true, theme: targets.builtinThemes[id] } };
        }
        const user = targets.theme.getState().userThemes.find(t => t.id === id);
        if (!user) return { ok: false, error: `テーマが見つかりません: ${id}` };
        return { ok: true, result: { id: user.id, name: user.name, builtin: false, theme: JSON.parse(user.source) } };
      }

      case "theme.add": {
        const source = typeof args.source === "string" ? args.source : "";
        if (!source) return { ok: false, error: "テーマ JSON が空です" };
        if (new TextEncoder().encode(source).byteLength > maxThemeSize) {
          return { ok: false, error: "テーマ JSON が大きすぎます（256KBまで）" };
        }
        const fallbackName = typeof args.name === "string" && args.name.trim() ? args.name.trim() : "カスタムテーマ";
        try {
          const item = targets.theme.addThemeText(source, fallbackName, args.apply === true);
          return { ok: true, result: { id: item.id, name: item.name, applied: args.apply === true } };
        } catch (error) {
          const problems = Array.isArray((error as { problems?: unknown }).problems)
            ? (error as { problems: string[] }).problems
            : [String((error as Error)?.message || error)];
          return { ok: false, error: "テーマを追加できませんでした", problems };
        }
      }

      case "theme.remove": {
        const id = String(args.id ?? "");
        if (!id) return { ok: false, error: "削除するテーマ ID を指定してください" };
        if (Object.hasOwn(targets.builtinThemes, id)) {
          return { ok: false, error: `組み込みテーマは削除できません: ${id}` };
        }
        const removed = targets.theme.removeThemeById(id);
        if (!removed) return { ok: false, error: `ユーザーテーマが見つかりません: ${id}` };
        return { ok: true, result: { removed: id, active: targets.theme.getState().settings.colorTheme } };
      }

      case "keybindings.get":
        return {
          ok: true,
          result: {
            overrides: targets.bindings.getOverrides(),
            commands: commands.map(c => ({ id: c.id, group: c.group, label: c.label, defaultKeys: c.keys })),
            reservedKeys,
          },
        };

      case "keybindings.update": {
        if (!isRecord(args.overrides)) return { ok: false, error: "overrides はオブジェクトで指定してください" };
        const base: Record<string, unknown> = args.replace === true ? {} : { ...targets.bindings.getOverrides() };
        const problems: string[] = [];
        for (const [id, keys] of Object.entries(args.overrides)) {
          if (!knownCommands.has(id)) {
            problems.push(`${id}: 存在しないコマンド ID です`);
            continue;
          }
          if (keys === null) {
            delete base[id];
            continue;
          }
          if (!Array.isArray(keys)) {
            problems.push(`${id}: キーの配列または null で指定してください`);
            continue;
          }
          for (const key of keys) {
            if (typeof key !== "string" || !key.trim()) {
              problems.push(`${id}: 空でない文字列で指定してください`);
            } else if (!assignable(key)) {
              problems.push(`${id}: "${key}" はショートカットとして割り当てできません`);
            } else if (reservedSet.has(canonical(key, mac))) {
              problems.push(`${id}: "${key}" は予約キーのため割り当てできません`);
            }
          }
          base[id] = keys;
        }
        if (problems.length) return { ok: false, error: "ショートカットの検証に失敗しました", problems };
        const next: Overrides = readOverrides(base, mac);
        // マージ後の全コマンド間でキー競合がないか検証する。
        const usedBy = new Map<string, string>();
        for (const cmd of commands) {
          for (const key of keysFor(cmd.id, next)) {
            const norm = canonical(key, mac);
            const existing = usedBy.get(norm);
            if (existing && existing !== cmd.id) {
              problems.push(`${cmd.id}: "${key}" は "${existing}" と競合しています`);
            } else {
              usedBy.set(norm, cmd.id);
            }
          }
        }
        if (problems.length) return { ok: false, error: "ショートカットが競合しています", problems };
        targets.bindings.replaceOverrides(next);
        return { ok: true, result: { overrides: targets.bindings.getOverrides() } };
      }

      case "notation.list": {
        const rules = targets.notation.rules;
        return { ok: true, result: { count: rules.length, rules } };
      }

      case "notation.update": {
        const current = args.replace === true ? [] : [...targets.notation.rules];
        const removeSet = new Set(Array.isArray(args.removeActuals) ? args.removeActuals.map(String) : []);
        const byActual = new Map(current.filter(r => !removeSet.has(r.actual)).map(r => [r.actual, r]));
        const problems: string[] = [];
        if (Array.isArray(args.rules)) {
          args.rules.forEach((item, index) => {
            if (!isRecord(item) || typeof item.actual !== "string" || typeof item.replacement !== "string") {
              problems.push(`rules[${index}]: { "actual": string, "replacement": string } 形式で指定してください`);
              return;
            }
            const actual = item.actual.trim();
            const replacement = item.replacement.trim();
            const problem = ruleProblem(actual, replacement);
            if (problem) {
              problems.push(`rules[${index}]: ${problem}`);
              return;
            }
            byActual.delete(actual);
            byActual.set(actual, { actual, replacement });
          });
        }
        if (byActual.size > maxRules) {
          problems.push(`rules: 上限 ${maxRules} 件を超えています`);
        }
        if (problems.length) return { ok: false, error: "校正ルールの検証に失敗しました", problems };
        const next = [...byActual.values()];
        targets.notation.set(next);
        return { ok: true, result: { count: next.length, rules: next } };
      }

      default:
        return { ok: false, error: `未知のコマンドです: ${request.command}` };
    }
  };
}
