// Poem 設定操作 CLI（Self-Documenting CLI）。
// ビルド時に rolldown で単一 CJS ファイル（Resources/cli/poem.cjs）へバンドルし、
// Resources/bin/poem から ELECTRON_RUN_AS_NODE=1 で起動される。
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import manifest from "../package.json";
import { builtinThemes } from "../web-editor/src/builtin-themes.ts";
import { buildCliSchema } from "../web-editor/src/cli-schema.ts";
import { parseRules } from "../web-editor/src/notation-rules.ts";
import cliServerModule from "./cli-server.cjs";

const { socketPathFor } = cliServerModule;

const VERSION = manifest.version;

const HELP_TEXT = `Poem 設定操作 CLI (v${VERSION})
起動中の Poem アプリへローカルソケット経由で設定を読み書きします。
※ 対象は設定のみ（メモ本文 Notes/*.poem は対象外）。

使い方:
  poem [グローバルオプション] <コマンド> [引数...]

グローバルオプション:
  --user-data <dir>   対象 Poem の userData フォルダを指定（ワークツリー版向け）
  --socket <path>     接続先ソケット / Named Pipe パスを直接指定
  -h, --help          このヘルプを表示
  -v, --version       バージョンを表示

コマンド:
  schema                                     全設定の仕様・範囲・テーマJSON形式・コマンドID・予約キーを JSON 出力（Poem 未起動でも動作）

  settings get                               現在の全設定（editor / window / wallpaper / layout）を JSON 出力
  settings set <dot.key> <value>             ドット記法で1項目を変更（例: editor.fontSize 16, layout.tools.outline left）
  settings apply [--json <str>|--file <p>]   JSON パッチで複数設定を更新（オプション省略時は stdin）
  settings schema                            poem schema の別名

  theme list                                 利用可能な組み込み・ユーザーテーマ一覧を出力
  theme get <id>                             指定テーマの JSON を出力（組み込みテーマも取得可）
  theme add <file|-> [--name <n>] [--apply]  テーマ JSON を追加（- で stdin、--name は JSON に name が無いときのフォールバック名、--apply で即時適用）
  theme remove <id>                          ユーザーテーマを削除

  keybindings get                            現在のショートカット上書き・全コマンド・予約キーを出力
  keybindings set <id> <key...>              ショートカットを設定（例: keybindings set strike Mod-Shift-x）
  keybindings set <id> --clear               ショートカットの割り当てを解除（空配列 []）
  keybindings set <id> --reset               ショートカットを既定値に戻す

  notation list                              現在の校正ルール一覧を出力
  notation add <actual> <replacement>        校正ルールを1件追加・更新
  notation remove <actual>                   校正ルールを1件削除
  notation import <file|-> [--replace]       TSV / CSV / JSON から校正ルールを一括取り込み（--replace で全置換）

例:
  poem schema
  poem settings get
  poem settings set editor.colorTheme night-reading
  poem settings set editor.fontSize 16
  poem settings set layout.panels.right.open true
  poem settings set layout.tools.outline left
  poem settings apply --json '{"editor":{"wrapWidth":720,"lineHeight":30},"window":{"transparency":30}}'
  poem theme add ./my-theme.json --apply
  poem keybindings set strike Mod-Shift-x
  poem notation add シュミレーション シミュレーション
`;

export function defaultUserDataDir(platform = process.platform, env = process.env, home = os.homedir()) {
  if (env.POEM_USER_DATA) return path.resolve(env.POEM_USER_DATA);
  if (platform === "darwin") return path.join(home, "Library", "Application Support", "Poem");
  if (platform === "win32") return path.join(env.APPDATA || path.join(home, "AppData", "Roaming"), "Poem");
  return path.join(env.XDG_CONFIG_HOME || path.join(home, ".config"), "Poem");
}

function readStdin() {
  return new Promise((resolve, reject) => {
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", chunk => { data += chunk; });
    process.stdin.on("end", () => resolve(data));
    process.stdin.on("error", reject);
  });
}

function coerceScalar(raw) {
  if (raw === "true") return true;
  if (raw === "false") return false;
  if (raw === "null") return null;
  if (/^-?\d+(?:\.\d+)?$/.test(raw)) return Number(raw);
  if ((raw.startsWith("{") && raw.endsWith("}")) || (raw.startsWith("[") && raw.endsWith("]"))) {
    try { return JSON.parse(raw); } catch { /* treat as string */ }
  }
  return raw;
}

export function buildPatchFromDotKey(dotKey, rawValue) {
  const rawParts = dotKey.split(".").filter(Boolean);
  if (rawParts.length < 2) {
    throw new Error(`キーは "editor.fontSize" のようにセクション付きで指定してください: ${dotKey}`);
  }
  // editor.colorCustomizations.<themeId>.<colorKey> は色キー自体に "." を含む場合がある（例: heading.foreground）。
  const parts = rawParts[0] === "editor" && rawParts[1] === "colorCustomizations" && rawParts.length > 4
    ? [rawParts[0], rawParts[1], rawParts[2], rawParts.slice(3).join(".")]
    : rawParts;
  const root = {};
  let cursor = root;
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i];
    if (part === "__proto__" || part === "constructor" || part === "prototype") {
      throw new Error(`不正なキー名です: ${dotKey}`);
    }
    cursor[part] = {};
    cursor = cursor[part];
  }
  const leaf = parts[parts.length - 1];
  if (leaf === "__proto__" || leaf === "constructor" || leaf === "prototype") {
    throw new Error(`不正なキー名です: ${dotKey}`);
  }
  cursor[leaf] = coerceScalar(rawValue);
  return root;
}

export function sendCliRequest(socketPath, request, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(socketPath);
    let buffer = "";
    let settled = false;

    const done = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      fn(value);
    };

    const timer = setTimeout(() => {
      done(reject, new Error("Poem からの応答がタイムアウトしました"));
    }, timeoutMs);

    socket.setEncoding("utf8");
    socket.on("connect", () => {
      socket.write(`${JSON.stringify(request)}\n`);
    });
    socket.on("data", chunk => {
      buffer += chunk;
      const newline = buffer.indexOf("\n");
      if (newline < 0) return;
      try {
        done(resolve, JSON.parse(buffer.slice(0, newline)));
      } catch (error) {
        done(reject, new Error(`不正な応答を受信しました: ${error.message}`));
      }
    });
    socket.on("error", error => {
      if (error.code === "ENOENT" || error.code === "ECONNREFUSED") {
        done(reject, new Error(`起動中の Poem に接続できません (${socketPath})。Poem を起動してから再実行してください。`));
      } else {
        done(reject, error);
      }
    });
    socket.on("end", () => {
      if (!settled) done(reject, new Error("Poem との接続が予期せず閉じられました"));
    });
  });
}

function printJson(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function fail(message, problems) {
  process.stderr.write(`Error: ${message}\n`);
  if (Array.isArray(problems) && problems.length) {
    for (const p of problems) process.stderr.write(`  - ${p}\n`);
  }
  return 1;
}

function readFileUtf8(filePath) {
  try {
    return { ok: true, text: fs.readFileSync(filePath, "utf8") };
  } catch (error) {
    return { ok: false, error: `ファイルを読み込めません (${filePath}): ${error.message}` };
  }
}

export async function runCli(argv, env = process.env) {
  let socketOverride = env.POEM_CLI_SOCKET || "";
  let userDataOverride = "";
  const rest = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--socket") {
      if (!argv[i + 1]) return fail("--socket にはパスを指定してください");
      socketOverride = argv[++i];
    } else if (arg === "--user-data") {
      if (!argv[i + 1]) return fail("--user-data にはディレクトリパスを指定してください");
      userDataOverride = path.resolve(argv[++i]);
    } else {
      rest.push(arg);
    }
  }

  if (!rest.length || rest.includes("-h") || rest.includes("--help")) {
    process.stdout.write(HELP_TEXT);
    return 0;
  }
  if (rest[0] === "-v" || rest[0] === "--version") {
    process.stdout.write(`${VERSION}\n`);
    return 0;
  }

  const [group, action, ...args] = rest;

  if (group === "schema" || (group === "settings" && action === "schema")) {
    const builtinMeta = Object.entries(builtinThemes).map(([id, theme]) => ({
      id, name: theme.name, type: theme.type,
    }));
    printJson(buildCliSchema(builtinMeta));
    return 0;
  }

  const socketPath = socketOverride || socketPathFor(userDataOverride || defaultUserDataDir(process.platform, env));

  async function call(command, payload = {}) {
    let response;
    try {
      response = await sendCliRequest(socketPath, { command, args: payload });
    } catch (error) {
      return fail(error.message);
    }
    if (!response.ok) return fail(response.error || "操作に失敗しました", response.problems);
    printJson(response.result);
    return 0;
  }

  if (group === "settings") {
    if (action === "get") return call("settings.get");
    if (action === "set") {
      if (args.length < 2) return fail("使い方: poem settings set <dot.key> <value>");
      try {
        const patch = buildPatchFromDotKey(args[0], args.slice(1).join(" "));
        return call("settings.apply", { patch });
      } catch (error) {
        return fail(error.message);
      }
    }
    if (action === "apply") {
      let jsonText = "";
      let provided = false;
      for (let i = 0; i < args.length; i++) {
        if (args[i] === "--json") {
          if (args[i + 1] === undefined) return fail("--json には JSON 文字列を指定してください");
          jsonText = args[++i];
          provided = true;
        } else if (args[i] === "--file") {
          if (!args[i + 1]) return fail("--file にはファイルパスを指定してください");
          const file = readFileUtf8(args[++i]);
          if (!file.ok) return fail(file.error);
          jsonText = file.text;
          provided = true;
        } else {
          return fail(`不明なオプションです: ${args[i]}`);
        }
      }
      if (!provided) jsonText = await readStdin();
      let patch;
      try {
        patch = JSON.parse(jsonText);
      } catch (error) {
        return fail(`JSON として読み取れません: ${error.message}`);
      }
      return call("settings.apply", { patch });
    }
    return fail(`不明な settings サブコマンド: ${action || "(なし)"} (get / set / apply / schema)`);
  }

  if (group === "theme") {
    if (action === "list") return call("theme.list");
    if (action === "get") {
      if (!args[0]) return fail("使い方: poem theme get <id>");
      return call("theme.get", { id: args[0] });
    }
    if (action === "add") {
      let file = "";
      let name = "";
      let apply = false;
      for (let i = 0; i < args.length; i++) {
        if (args[i] === "--apply") apply = true;
        else if (args[i] === "--name") {
          if (!args[i + 1]) return fail("--name にはテーマ名を指定してください");
          name = args[++i];
        } else if (!file) file = args[i];
      }
      if (!file) return fail("使い方: poem theme add <file|-> [--name <name>] [--apply]");
      let source;
      if (file === "-") {
        source = await readStdin();
      } else {
        const read = readFileUtf8(file);
        if (!read.ok) return fail(read.error);
        source = read.text;
      }
      const fallbackName = name || (file === "-" ? "カスタムテーマ" : path.basename(file).replace(/\.json$/i, ""));
      return call("theme.add", { source, name: fallbackName, apply });
    }
    if (action === "remove") {
      if (!args[0]) return fail("使い方: poem theme remove <id>");
      return call("theme.remove", { id: args[0] });
    }
    return fail(`不明な theme サブコマンド: ${action || "(なし)"} (list / get / add / remove)`);
  }

  if (group === "keybindings") {
    if (action === "get") return call("keybindings.get");
    if (action === "set") {
      const id = args[0];
      if (!id) return fail("使い方: poem keybindings set <commandId> <key...> | --clear | --reset");
      const restKeys = args.slice(1);
      if (restKeys.includes("--reset")) return call("keybindings.update", { overrides: { [id]: null } });
      if (restKeys.includes("--clear")) return call("keybindings.update", { overrides: { [id]: [] } });
      if (!restKeys.length) return fail("キーを指定するか、--clear または --reset を指定してください");
      return call("keybindings.update", { overrides: { [id]: restKeys } });
    }
    return fail(`不明な keybindings サブコマンド: ${action || "(なし)"} (get / set)`);
  }

  if (group === "notation") {
    if (action === "list") return call("notation.list");
    if (action === "add") {
      if (args.length < 2) return fail("使い方: poem notation add <actual> <replacement>");
      return call("notation.update", { rules: [{ actual: args[0], replacement: args[1] }] });
    }
    if (action === "remove") {
      if (!args[0]) return fail("使い方: poem notation remove <actual>");
      return call("notation.update", { removeActuals: [args[0]] });
    }
    if (action === "import") {
      let file = "";
      let replace = false;
      for (let i = 0; i < args.length; i++) {
        if (args[i] === "--replace") replace = true;
        else if (!file) file = args[i];
      }
      if (!file) return fail("使い方: poem notation import <file|-> [--replace]");
      let text;
      if (file === "-") {
        text = await readStdin();
      } else {
        const read = readFileUtf8(file);
        if (!read.ok) return fail(read.error);
        text = read.text;
      }
      const parsed = parseRules(text);
      if (parsed.problems.length) return fail("校正ルールの読み込みに失敗しました", parsed.problems);
      return call("notation.update", { rules: parsed.rules, replace });
    }
    return fail(`不明な notation サブコマンド: ${action || "(なし)"} (list / add / remove / import)`);
  }

  return fail(`不明なコマンドです: ${group}（poem --help で一覧を確認してください）`);
}

const isMain = process.argv[1] && (
  path.basename(process.argv[1]) === "poem.cjs" ||
  path.basename(process.argv[1]) === "cli.mjs"
);
if (isMain) {
  runCli(process.argv.slice(2))
    .then(code => { process.exitCode = code; })
    .catch(error => {
      process.stderr.write(`Error: ${error?.message || error}\n`);
      process.exitCode = 1;
    });
}
