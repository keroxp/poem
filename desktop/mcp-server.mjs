// Poem 設定管理用の stdio MCP サーバー（JSON-RPC 2.0）。
// ビルド時に rolldown で単一 CJS ファイルへバンドルし、Resources/mcp/server.cjs に同梱する。
// ユーザー環境に Node.js がなくても ELECTRON_RUN_AS_NODE=1 で Poem 実行ファイルから起動できる。
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { builtinThemes } from "../web-editor/src/builtin-themes.ts";
import { commands, reservedKeys } from "../web-editor/src/keybindings.ts";
import { fallbackThemes, parseTheme, readSettings } from "../web-editor/src/theme.ts";
import {
  defaultWallpaperSettings,
  defaultWindowBackground,
  parseKeybindingsFile,
  parseNotationRulesFile,
  parseSettingsFile,
  parseThemeFiles,
  serializeKeybindingsFile,
  serializeNotationRulesFile,
  serializeSettingsFile,
} from "../web-editor/src/settings-codec.ts";
import settingsStoreModule from "./settings-store.cjs";

const { SettingsStore, themeFileFromId, themeIdFromFile } = settingsStoreModule;

const PROTOCOL_VERSION = "2024-11-05";

export function defaultUserDataDir(platform = process.platform, env = process.env, home = os.homedir()) {
  if (env.POEM_USER_DATA) return path.resolve(env.POEM_USER_DATA);
  if (platform === "darwin") return path.join(home, "Library", "Application Support", "Poem");
  if (platform === "win32") return path.join(env.APPDATA || path.join(home, "AppData", "Roaming"), "Poem");
  return path.join(env.XDG_CONFIG_HOME || path.join(home, ".config"), "Poem");
}

function parseArgs(argv) {
  let userData = "";
  let docsDir = "";
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--user-data" && argv[i + 1]) userData = path.resolve(argv[++i]);
    else if (argv[i] === "--docs-dir" && argv[i + 1]) docsDir = path.resolve(argv[++i]);
  }
  return { userData, docsDir };
}

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function deepMergeEditor(base, patch) {
  const next = { ...base, ...patch };
  if (isRecord(patch.colorCustomizations)) {
    const merged = { ...base.colorCustomizations };
    for (const [id, map] of Object.entries(patch.colorCustomizations)) {
      if (map === null) delete merged[id];
      else if (isRecord(map)) {
        const entry = { ...(merged[id] ?? {}) };
        for (const [k, v] of Object.entries(map)) {
          if (v === null) delete entry[k];
          else entry[k] = v;
        }
        merged[id] = entry;
      }
    }
    next.colorCustomizations = merged;
  }
  if (isRecord(patch.shapeCustomizations)) {
    const merged = { ...base.shapeCustomizations };
    for (const [id, map] of Object.entries(patch.shapeCustomizations)) {
      if (map === null) delete merged[id];
      else if (isRecord(map)) {
        const entry = { ...(merged[id] ?? {}) };
        for (const [k, v] of Object.entries(map)) {
          if (v === null) delete entry[k];
          else entry[k] = v;
        }
        merged[id] = entry;
      }
    }
    next.shapeCustomizations = merged;
  }
  return next;
}

const TOOL_DEFINITIONS = [
  {
    name: "get_settings",
    description: "Poem の現在の設定（settings.json: エディタ見た目・文字組み・ウィンドウ背景・壁紙表示設定）を取得します。",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "update_settings",
    description: "Poem の設定（settings.json）を部分更新または更新します。検証エラーがある場合は書き込まずエラー一覧を返します。",
    inputSchema: {
      type: "object",
      properties: {
        editor: { type: "object", description: "colorTheme, colorCustomizations, shapeCustomizations, 文字組み項目（部分更新可）" },
        window: { type: "object", description: "transparency (0〜100), fade ({ easing, duration })" },
        wallpaper: { type: "object", description: "enabled, layouts, slideshow" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "list_themes",
    description: "Poem で利用可能な組み込みテーマとユーザーテーマの一覧を取得します。",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "get_theme",
    description: "指定したテーマ ID（組み込み ID または user:<slug>）のテーマ JSON を取得します。",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "テーマ ID（例: \"paper\", \"user:matcha\"）" } },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "upsert_theme",
    description: "ユーザーテーマ（themes/<slug>.json）を作成または更新します。任意 CSS は不可。apply: true を指定すると同時に適用します。",
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", description: "テーマのファイル名ベース（例: \"matcha\" → ID は \"user:matcha\"）" },
        theme: { type: "object", description: "Poem テーマ JSON オブジェクト（format: \"poem-theme\", version: 1, type: \"light\"|\"dark\" 必須）" },
        apply: { type: "boolean", description: "true の場合、作成・更新後に settings.json の colorTheme もこのテーマへ切り替えます" },
      },
      required: ["slug", "theme"],
      additionalProperties: false,
    },
  },
  {
    name: "delete_theme",
    description: "ユーザーテーマを削除します。組み込みテーマは削除できません。",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "削除するユーザーテーマ ID（例: \"user:matcha\"）" } },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "get_keybindings",
    description: "現在のキーボードショートカット上書き（keybindings.json）、全コマンド一覧、予約キー一覧を取得します。",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "update_keybindings",
    description: "キーボードショートカット（keybindings.json）を更新します。既定では既存の上書きへマージします（null 値で上書き解除、空配列 [] で割り当て解除）。",
    inputSchema: {
      type: "object",
      properties: {
        overrides: { type: "object", description: "コマンド ID → CodeMirror キー配列（例: { \"strike\": [\"Mod-Shift-x\"] }）" },
        replace: { type: "boolean", description: "true の場合、keybindings.json 全体を overrides で置き換えます" },
      },
      required: ["overrides"],
      additionalProperties: false,
    },
  },
  {
    name: "get_notation_rules",
    description: "現在の校正ルール一覧（notation-rules.json）を取得します。",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "update_notation_rules",
    description: "校正ルール（notation-rules.json）を追加・更新・削除します。replacement に actual を含むルールはエラーになります。",
    inputSchema: {
      type: "object",
      properties: {
        rules: {
          type: "array",
          items: {
            type: "object",
            properties: { actual: { type: "string" }, replacement: { type: "string" } },
            required: ["actual", "replacement"],
          },
          description: "追加・更新（または replace: true 時は全置換）するルール配列",
        },
        removeActuals: {
          type: "array",
          items: { type: "string" },
          description: "削除するルールの actual 文字列の配列",
        },
        replace: { type: "boolean", description: "true の場合、ルール一覧全体を rules で置き換えます" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_settings_status",
    description: "Poem 本体が最後に出力した設定検証結果（settings-status.json）を取得します。",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
];

export function createMcpHandler({ userDataDir, docsDir = "", appVersion = "0.2.0" }) {
  const store = new SettingsStore(userDataDir, { appVersion });
  const builtinIds = Object.keys(builtinThemes);
  const builtinNames = Object.values(builtinThemes).map(t => t.name);

  async function loadCurrentCombined(snapshot) {
    const { userThemes, statuses } = parseThemeFiles(snapshot.themes, builtinNames);
    const validThemeIds = [...builtinIds, ...userThemes.map(t => t.id)];
    if (snapshot.settings.exists && snapshot.settings.text !== null) {
      const parsed = parseSettingsFile(snapshot.settings.text, validThemeIds);
      if (parsed.value) return { combined: parsed.value, userThemes, themeStatuses: statuses, validThemeIds };
    }
    return {
      combined: {
        editor: readSettings(null, validThemeIds),
        window: { ...defaultWindowBackground, fade: { ...defaultWindowBackground.fade } },
        wallpaper: { ...defaultWallpaperSettings, layouts: {}, slideshow: { ...defaultWallpaperSettings.slideshow } },
      },
      userThemes,
      themeStatuses: statuses,
      validThemeIds,
    };
  }

  async function callTool(name, args = {}) {
    const snapshot = await store.load();

    if (name === "get_settings") {
      const { combined } = await loadCurrentCombined(snapshot);
      return { content: [{ type: "text", text: JSON.stringify({ version: 1, ...combined }, null, 2) }] };
    }

    if (name === "update_settings") {
      const { combined, validThemeIds } = await loadCurrentCombined(snapshot);
      const next = {
        version: 1,
        editor: isRecord(args.editor) ? deepMergeEditor(combined.editor, args.editor) : combined.editor,
        window: isRecord(args.window) ? {
          ...combined.window,
          ...args.window,
          fade: isRecord(args.window.fade) ? { ...combined.window.fade, ...args.window.fade } : combined.window.fade,
        } : combined.window,
        wallpaper: isRecord(args.wallpaper) ? {
          ...combined.wallpaper,
          ...args.wallpaper,
          layouts: isRecord(args.wallpaper.layouts) ? { ...combined.wallpaper.layouts, ...args.wallpaper.layouts } : combined.wallpaper.layouts,
          slideshow: isRecord(args.wallpaper.slideshow) ? { ...combined.wallpaper.slideshow, ...args.wallpaper.slideshow } : combined.wallpaper.slideshow,
        } : combined.wallpaper,
      };
      const candidateText = JSON.stringify(next, null, 2);
      const parsed = parseSettingsFile(candidateText, validThemeIds);
      if (!parsed.value || !parsed.status.ok) {
        return {
          isError: true,
          content: [{ type: "text", text: JSON.stringify({ ok: false, problems: parsed.status.problems }, null, 2) }],
        };
      }
      await store.saveFile("settings", serializeSettingsFile(parsed.value));
      return {
        content: [{ type: "text", text: JSON.stringify({ ok: true, settings: { version: 1, ...parsed.value } }, null, 2) }],
      };
    }

    if (name === "list_themes") {
      const { userThemes, themeStatuses } = await loadCurrentCombined(snapshot);
      const builtins = builtinIds.map(id => ({ id, name: builtinThemes[id].name, type: builtinThemes[id].type, builtin: true }));
      const users = userThemes.map(t => {
        const parsed = parseTheme(t.source);
        return { id: t.id, name: t.name, type: parsed.type, builtin: false };
      });
      return {
        content: [{ type: "text", text: JSON.stringify({ builtins, userThemes: users, fileStatuses: themeStatuses }, null, 2) }],
      };
    }

    if (name === "get_theme") {
      const id = String(args.id ?? "");
      if (Object.hasOwn(builtinThemes, id)) {
        return { content: [{ type: "text", text: JSON.stringify({ id, builtin: true, theme: builtinThemes[id] }, null, 2) }] };
      }
      const entry = snapshot.themes.find(t => t.id === id);
      if (!entry) {
        return { isError: true, content: [{ type: "text", text: `テーマが見つかりません: ${id}` }] };
      }
      if (!entry.text && entry.size > 0) {
        return {
          content: [{
            type: "text",
            text: JSON.stringify({ id: entry.id, file: entry.file, builtin: false, parseError: "ファイルが大きすぎるため読み込めませんでした", size: entry.size }, null, 2),
          }],
        };
      }
      try {
        return { content: [{ type: "text", text: JSON.stringify({ id: entry.id, file: entry.file, builtin: false, theme: JSON.parse(entry.text) }, null, 2) }] };
      } catch (error) {
        return {
          content: [{
            type: "text",
            text: JSON.stringify({ id: entry.id, file: entry.file, builtin: false, parseError: String(error?.message || error), rawText: entry.text }, null, 2),
          }],
        };
      }
    }

    if (name === "upsert_theme") {
      const slug = String(args.slug ?? "").trim();
      let file;
      try {
        file = themeFileFromId(slug.startsWith("user:") || slug.startsWith("user-") ? slug : `user:${slug}`);
      } catch {
        return { isError: true, content: [{ type: "text", text: `不正な slug です: ${slug}` }] };
      }
      const id = themeIdFromFile(file);
      const source = typeof args.theme === "string" ? args.theme : JSON.stringify(args.theme, null, 2);
      try {
        parseTheme(source);
      } catch (error) {
        const problems = Array.isArray(error?.problems) ? error.problems : [String(error?.message || error)];
        return { isError: true, content: [{ type: "text", text: JSON.stringify({ ok: false, problems }, null, 2) }] };
      }
      const saved = await store.saveTheme(id, source);
      if (args.apply === true) {
        const refreshed = await store.load();
        const { combined, validThemeIds } = await loadCurrentCombined(refreshed);
        const nextEditor = { ...combined.editor, colorTheme: saved.id };
        const parsed = parseSettingsFile(serializeSettingsFile({ ...combined, editor: nextEditor }), validThemeIds);
        if (parsed.value) await store.saveFile("settings", serializeSettingsFile(parsed.value));
      }
      return {
        content: [{ type: "text", text: JSON.stringify({ ok: true, id: saved.id, file: saved.file, applied: args.apply === true }, null, 2) }],
      };
    }

    if (name === "delete_theme") {
      const id = String(args.id ?? "");
      if (Object.hasOwn(builtinThemes, id)) {
        return { isError: true, content: [{ type: "text", text: `組み込みテーマは削除できません: ${id}` }] };
      }
      try {
        themeFileFromId(id);
      } catch {
        return { isError: true, content: [{ type: "text", text: `不正なテーマ ID です: ${id}` }] };
      }
      // 削除前に現在の settings.json と対象テーマの type を確認しておく。
      const targetEntry = snapshot.themes.find(t => t.id === id);
      let fallbackTheme = fallbackThemes.light;
      if (targetEntry?.text) {
        try {
          const parsedTarget = parseTheme(targetEntry.text);
          fallbackTheme = fallbackThemes[parsedTarget.type];
        } catch { /* 壊れたテーマは light フォールバックにする。 */ }
      }
      const { combined: beforeDelete } = await loadCurrentCombined(snapshot);
      const needsSettingsUpdate = snapshot.settings.exists && (
        beforeDelete.editor.colorTheme === id ||
        Object.hasOwn(beforeDelete.editor.colorCustomizations ?? {}, id) ||
        Object.hasOwn(beforeDelete.editor.shapeCustomizations ?? {}, id)
      );

      await store.deleteTheme(id);
      if (needsSettingsUpdate) {
        const refreshed = await store.load();
        const { validThemeIds } = await loadCurrentCombined(refreshed);
        const nextColorCustomizations = { ...(beforeDelete.editor.colorCustomizations ?? {}) };
        delete nextColorCustomizations[id];
        const nextShapeCustomizations = { ...(beforeDelete.editor.shapeCustomizations ?? {}) };
        delete nextShapeCustomizations[id];
        const nextEditor = readSettings({
          ...beforeDelete.editor,
          colorTheme: beforeDelete.editor.colorTheme === id ? fallbackTheme : beforeDelete.editor.colorTheme,
          colorCustomizations: nextColorCustomizations,
          shapeCustomizations: nextShapeCustomizations,
        }, validThemeIds);
        await store.saveFile("settings", serializeSettingsFile({ ...beforeDelete, editor: nextEditor }));
      }
      return { content: [{ type: "text", text: JSON.stringify({ ok: true, deleted: id }, null, 2) }] };
    }

    if (name === "get_keybindings") {
      const mac = process.platform === "darwin";
      let overrides = {};
      if (snapshot.keybindings.exists && snapshot.keybindings.text !== null) {
        const parsed = parseKeybindingsFile(snapshot.keybindings.text, mac);
        if (parsed.value) overrides = parsed.value;
      }
      return {
        content: [{
          type: "text",
          text: JSON.stringify({ overrides, commands, reservedKeys }, null, 2),
        }],
      };
    }

    if (name === "update_keybindings") {
      const mac = process.platform === "darwin";
      if (!isRecord(args.overrides)) {
        return { isError: true, content: [{ type: "text", text: "overrides はオブジェクトで指定してください" }] };
      }
      let base = {};
      if (!args.replace && snapshot.keybindings.exists && snapshot.keybindings.text !== null) {
        const parsed = parseKeybindingsFile(snapshot.keybindings.text, mac);
        if (parsed.value) base = { ...parsed.value };
      }
      for (const [id, keys] of Object.entries(args.overrides)) {
        if (keys === null) delete base[id];
        else base[id] = keys;
      }
      const parsed = parseKeybindingsFile(JSON.stringify(base, null, 2), mac);
      if (!parsed.value || !parsed.status.ok) {
        return {
          isError: true,
          content: [{ type: "text", text: JSON.stringify({ ok: false, problems: parsed.status.problems }, null, 2) }],
        };
      }
      await store.saveFile("keybindings", serializeKeybindingsFile(parsed.value));
      return { content: [{ type: "text", text: JSON.stringify({ ok: true, overrides: parsed.value }, null, 2) }] };
    }

    if (name === "get_notation_rules") {
      let rules = [];
      if (snapshot.notationRules.exists && snapshot.notationRules.text !== null) {
        const parsed = parseNotationRulesFile(snapshot.notationRules.text);
        if (parsed.value) rules = parsed.value;
      }
      return { content: [{ type: "text", text: JSON.stringify({ version: 1, count: rules.length, rules }, null, 2) }] };
    }

    if (name === "update_notation_rules") {
      let current = [];
      if (!args.replace && snapshot.notationRules.exists && snapshot.notationRules.text !== null) {
        const parsed = parseNotationRulesFile(snapshot.notationRules.text);
        if (parsed.value) current = parsed.value;
      }
      const removeSet = new Set(Array.isArray(args.removeActuals) ? args.removeActuals.map(String) : []);
      const merged = current.filter(r => !removeSet.has(r.actual));
      if (Array.isArray(args.rules)) merged.push(...args.rules);
      const parsed = parseNotationRulesFile(JSON.stringify({ version: 1, rules: merged }, null, 2));
      if (!parsed.value || !parsed.status.ok) {
        return {
          isError: true,
          content: [{ type: "text", text: JSON.stringify({ ok: false, problems: parsed.status.problems }, null, 2) }],
        };
      }
      await store.saveFile("notationRules", serializeNotationRulesFile(parsed.value));
      return {
        content: [{ type: "text", text: JSON.stringify({ ok: true, count: parsed.value.length, rules: parsed.value }, null, 2) }],
      };
    }

    if (name === "get_settings_status") {
      try {
        const text = await fsp.readFile(store.statusPath, "utf8");
        return { content: [{ type: "text", text }] };
      } catch (error) {
        if (error.code === "ENOENT") {
          return { content: [{ type: "text", text: JSON.stringify({ exists: false, message: "settings-status.json はまだ生成されていません（Poem を起動すると生成されます）" }, null, 2) }] };
        }
        throw error;
      }
    }

    return { isError: true, content: [{ type: "text", text: `Unknown tool: ${name}` }] };
  }

  const docResources = [
    { uri: "poem://docs/settings", name: "settings.json 仕様", file: "settings.md" },
    { uri: "poem://docs/theme", name: "テーマ JSON 仕様", file: "theme.md" },
    { uri: "poem://docs/keybindings", name: "keybindings.json 仕様", file: "keybindings.md" },
    { uri: "poem://docs/notation-rules", name: "notation-rules.json 仕様", file: "notation-rules.md" },
  ];

  async function handleMessage(message) {
    if (!message || typeof message !== "object" || message.jsonrpc !== "2.0") return null;
    const { id, method, params } = message;
    if (id === undefined) return null; // notification

    try {
      if (method === "initialize") {
        return {
          jsonrpc: "2.0",
          id,
          result: {
            protocolVersion: typeof params?.protocolVersion === "string" ? params.protocolVersion : PROTOCOL_VERSION,
            capabilities: { tools: {}, resources: {} },
            serverInfo: { name: "poem-settings", version: appVersion },
          },
        };
      }
      if (method === "ping") {
        return { jsonrpc: "2.0", id, result: {} };
      }
      if (method === "tools/list") {
        return { jsonrpc: "2.0", id, result: { tools: TOOL_DEFINITIONS } };
      }
      if (method === "tools/call") {
        const result = await callTool(params?.name, params?.arguments ?? {});
        return { jsonrpc: "2.0", id, result };
      }
      if (method === "resources/list") {
        const resources = docResources
          .filter(doc => docsDir && fs.existsSync(path.join(docsDir, doc.file)))
          .map(doc => ({ uri: doc.uri, name: doc.name, mimeType: "text/markdown" }));
        resources.push({ uri: "poem://settings/status", name: "settings-status.json", mimeType: "application/json" });
        return { jsonrpc: "2.0", id, result: { resources } };
      }
      if (method === "resources/read") {
        const uri = params?.uri;
        if (uri === "poem://settings/status") {
          const text = fs.existsSync(store.statusPath) ? await fsp.readFile(store.statusPath, "utf8") : "{}";
          return { jsonrpc: "2.0", id, result: { contents: [{ uri, mimeType: "application/json", text }] } };
        }
        const doc = docResources.find(d => d.uri === uri);
        if (doc && docsDir && fs.existsSync(path.join(docsDir, doc.file))) {
          const text = await fsp.readFile(path.join(docsDir, doc.file), "utf8");
          return { jsonrpc: "2.0", id, result: { contents: [{ uri, mimeType: "text/markdown", text }] } };
        }
        return { jsonrpc: "2.0", id, error: { code: -32602, message: `Resource not found: ${uri}` } };
      }
      return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } };
    } catch (error) {
      return { jsonrpc: "2.0", id, error: { code: -32603, message: String(error?.message || error) } };
    }
  }

  return { handleMessage };
}

export function startStdioServer(options) {
  const handler = createMcpHandler(options);
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  let chain = Promise.resolve();
  rl.on("line", line => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } })}\n`);
      return;
    }
    chain = chain.then(async () => {
      const response = await handler.handleMessage(parsed);
      if (response) process.stdout.write(`${JSON.stringify(response)}\n`);
    }).catch(error => {
      process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: parsed?.id ?? null, error: { code: -32603, message: String(error?.message || error) } })}\n`);
    });
  });
}

// CLI エントリーポイントとして直接起動された場合のみ stdio サーバーを開始する。
const isMain = process.argv[1] && (
  path.basename(process.argv[1]) === "server.cjs" ||
  path.basename(process.argv[1]) === "mcp-server.mjs"
);
if (isMain) {
  const cli = parseArgs(process.argv.slice(2));
  const userDataDir = cli.userData || defaultUserDataDir();
  const defaultDocs = path.resolve(path.dirname(process.argv[1]), "..", "skills", "poem", "references");
  const docsDir = cli.docsDir || (fs.existsSync(defaultDocs) ? defaultDocs : "");
  startStdioServer({ userDataDir, docsDir });
}
