// Poem 設定操作 CLI（Self-Documenting CLI）。
// ビルド時に rolldown で単一 CJS ファイル（Resources/cli/poem.cjs）へバンドルし、
// Resources/bin/poem から ELECTRON_RUN_AS_NODE=1 で起動される。
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { builtinThemes } from "../web-editor/src/builtin-themes.ts";
import { buildCliSchema } from "../web-editor/src/cli-schema.ts";
import { parseRules } from "../web-editor/src/notation-rules.ts";
import { wallpaperExtensions } from "../web-editor/src/window-view.ts";
import cliServerModule from "./cli-server.cjs";

const { socketPathFor } = cliServerModule;

// 版は stageCli がビルド時に __POEM_VERSION__ として埋め込む。ソースを直接実行したときは不明。
const VERSION = typeof __POEM_VERSION__ === "undefined" ? "unknown" : __POEM_VERSION__;

const HELP_TEXT = `Poem CLI (v${VERSION})
ファイルを開く操作や、起動中の Poem アプリの設定確認・変更を行います。

使い方:
  poem [グローバルオプション] <ファイル...>
  poem [グローバルオプション] <コマンド> [引数...]

グローバルオプション:
  --user-data <dir>   対象 Poem の userData フォルダを指定（ワークツリー版向け）
  --socket <path>     接続先ソケット / Named Pipe パスを直接指定
  -h, --help          このヘルプを表示
  -v, --version       バージョンを表示

コマンド:
  open <file...>                             .poem / .md / .markdown ファイルを Poem で開く（poem <file...> と同等）
  schema                                     全設定の仕様・範囲・テーマJSON形式・コマンドID・予約キーを JSON 出力（Poem 未起動でも動作）

  settings get                               現在の全設定（editor / window / wallpaper / layout）を JSON 出力
  settings set <dot.key> <value>             ドット記法で1項目を変更（例: editor.fontSize 16, layout.tools.outline left）
  settings apply [--json <str>|--file <p>]   JSON パッチで複数設定を更新（オプション省略時は stdin）
  settings schema                            poem schema の別名

  theme list                                 利用可能な組み込み・ユーザーテーマ一覧を出力
  theme get <id>                             指定テーマの JSON を出力（組み込みテーマも取得可）
  theme add <file|-> [--name <n>] [--apply]  テーマ JSON を追加（- で stdin、--name は JSON に name が無いときのフォールバック名、--apply で即時適用）
  theme remove <id>                          ユーザーテーマを削除

  wallpaper list                             登録済みの壁紙一覧・選択状態・表示設定・スライドショー設定を出力
  wallpaper add <file...> [--name <n>]       画像ファイルを壁紙に追加（png / jpg / jpeg / gif / webp / avif / bmp、--name は単一追加時のみ）
  wallpaper select <id> [--show]             指定した壁紙に切り替え（--show で非表示時にも表示をオン）
  wallpaper next                             次の壁紙に切り替え
  wallpaper prev                             前の壁紙に切り替え
  wallpaper reorder <id...>                  壁紙の表示・スライドショー順を並び替え（全 ID を指定）
  wallpaper remove <id|--all>                壁紙を削除（--all で全削除）
  wallpaper show                             壁紙の表示をオンにする
  wallpaper hide                             壁紙の表示をオフにする
  wallpaper layout [<id>] [--fit cover|contain] [--x 0..100] [--y 0..100] [--center]
                                             壁紙の表示方法・位置を変更（<id> 省略時は現在選択中の壁紙）
  wallpaper slideshow [--enable|--disable] [--interval <n>] [--unit seconds|minutes] [--order sequential|random]
                                             スライドショー設定を確認・変更

  keybindings get                            現在のショートカット上書き・全コマンド・予約キーを出力
  keybindings set <id> <key...>              ショートカットを設定（例: keybindings set strike Mod-Shift-x）
  keybindings set <id> --clear               ショートカットの割り当てを解除（空配列 []）
  keybindings set <id> --reset               ショートカットを既定値に戻す

  notation list                              現在の校正ルール一覧を出力
  notation add <actual> <replacement>        校正ルールを1件追加・更新
  notation remove <actual>                   校正ルールを1件削除
  notation import <file|-> [--replace]       TSV / CSV / JSON から校正ルールを一括取り込み（--replace で全置換）

例:
  poem README.md
  poem open ./notes/idea.poem
  poem schema
  poem settings get
  poem settings set editor.colorTheme night-reading
  poem settings set editor.fontSize 16
  poem settings set layout.panels.right.open true
  poem settings set layout.tools.outline left
  poem settings apply --json '{"editor":{"wrapWidth":720,"lineHeight":30},"window":{"transparency":30}}'
  poem theme add ./my-theme.json --apply
  poem wallpaper list
  poem wallpaper add ./bg.png --name "夕焼け"
  poem wallpaper layout --fit contain --center
  poem wallpaper slideshow --enable --interval 5 --unit minutes --order random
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
        done(reject, Object.assign(
          new Error(`起動中の Poem に接続できません (${socketPath})。Poem を起動してから再実行してください。`),
          { code: "ENOTRUNNING" },
        ));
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

const SUBCOMMANDS = new Set(["schema", "settings", "theme", "wallpaper", "keybindings", "notation", "open"]);
const SUPPORTED_EXT = /\.(?:poem|md|markdown)$/i;
const WALLPAPER_EXT = new Set(wallpaperExtensions);

function isSupportedWallpaperPath(filePath) {
  const ext = path.extname(filePath).slice(1).toLowerCase();
  return WALLPAPER_EXT.has(ext);
}

function parseFiniteNumber(raw, flagName) {
  if (typeof raw !== "string" || !/^-?\d+(?:\.\d+)?$/.test(raw)) {
    return { ok: false, error: `${flagName} には数値を指定してください: ${raw ?? "(なし)"}` };
  }
  const value = Number(raw);
  if (!Number.isFinite(value)) return { ok: false, error: `${flagName} には有限の数値を指定してください` };
  return { ok: true, value };
}

function fileFormatOf(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".poem") return "poem";
  if (ext === ".md" || ext === ".markdown") return "markdown";
  return null;
}

function isLikelyFileArg(arg) {
  return arg.includes("/") || arg.includes("\\") || SUPPORTED_EXT.test(arg) || fs.existsSync(arg);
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

  async function call(command, payload = {}, timeoutMs = 5000) {
    let response;
    try {
      response = await sendCliRequest(socketPath, { command, args: payload }, timeoutMs);
    } catch (error) {
      return fail(error.message);
    }
    if (!response.ok) return fail(response.error || "操作に失敗しました", response.problems);
    printJson(response.result);
    return 0;
  }

  async function openFiles(rawPaths) {
    if (!rawPaths.length) return fail("使い方: poem open <file...>（または poem <file...>）");
    const resolved = [];
    for (const raw of rawPaths) {
      if (!raw) return fail("ファイルパスが空です");
      const target = path.resolve(raw);
      let stat;
      try {
        stat = fs.statSync(target);
      } catch (error) {
        if (error.code === "ENOENT") return fail(`ファイルが見つかりません: ${raw}`);
        return fail(`ファイルを確認できません (${raw}): ${error.message}`);
      }
      if (stat.isDirectory()) return fail(`ディレクトリは開けません: ${raw}`);
      if (!stat.isFile()) return fail(`通常のファイル以外は開けません: ${raw}`);
      const format = fileFormatOf(target);
      if (!format) {
        return fail(`対応していないファイル形式です: ${raw}（.poem / .md / .markdown のみ）`);
      }
      let real;
      try {
        real = fs.realpathSync(target);
      } catch (error) {
        return fail(`ファイルの実体を確認できません (${raw}): ${error.message}`);
      }
      if (fileFormatOf(real) !== format) {
        return fail(`対応していないファイル形式です: ${raw}（実体の拡張子が一致しません）`);
      }
      resolved.push(target);
    }
    try {
      const response = await sendCliRequest(socketPath, { command: "app.openFiles", args: { paths: resolved } });
      if (!response.ok) return fail(response.error || "ファイルを開けませんでした", response.problems);
      printJson(response.result);
      return 0;
    } catch (error) {
      if (error.code === "ENOTRUNNING" && !socketOverride && !userDataOverride && env.POEM_APP_BIN && fs.existsSync(env.POEM_APP_BIN)) {
        const launchEnv = { ...env };
        delete launchEnv.ELECTRON_RUN_AS_NODE;
        delete launchEnv.POEM_APP_BIN;
        const launched = await new Promise(resolve => {
          const child = spawn(env.POEM_APP_BIN, resolved, { detached: true, stdio: "ignore", env: launchEnv });
          child.once("error", spawnErr => resolve({ ok: false, error: spawnErr.message }));
          child.once("spawn", () => {
            child.unref();
            resolve({ ok: true });
          });
        });
        if (!launched.ok) return fail(`Poem を起動できませんでした: ${launched.error}`);
        printJson({ opened: resolved, launched: true });
        return 0;
      }
      return fail(error.message);
    }
  }

  if (group === "open") return openFiles(rest.slice(1));
  if (!SUBCOMMANDS.has(group) && isLikelyFileArg(group)) return openFiles(rest);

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

  if (group === "wallpaper") {
    if (action === "list") {
      if (args.length) return fail(`余分な引数です: ${args[0]}`);
      return call("wallpaper.list");
    }
    if (action === "add") {
      let name = "";
      const rawFiles = [];
      for (let i = 0; i < args.length; i++) {
        if (args[i] === "--name") {
          if (!args[i + 1]) return fail("--name には壁紙名を指定してください");
          name = args[++i];
        } else if (args[i].startsWith("--")) {
          return fail(`不明なオプションです: ${args[i]}`);
        } else {
          rawFiles.push(args[i]);
        }
      }
      if (!rawFiles.length) return fail("使い方: poem wallpaper add <file...> [--name <name>]");
      if (name && rawFiles.length > 1) return fail("--name は1ファイルずつ追加するときだけ指定できます");
      const resolved = [];
      for (const raw of rawFiles) {
        if (!raw) return fail("ファイルパスが空です");
        const target = path.resolve(raw);
        let stat;
        try {
          stat = fs.statSync(target);
        } catch (error) {
          if (error.code === "ENOENT") return fail(`ファイルが見つかりません: ${raw}`);
          return fail(`ファイルを確認できません (${raw}): ${error.message}`);
        }
        if (stat.isDirectory()) return fail(`ディレクトリは追加できません: ${raw}`);
        if (!stat.isFile()) return fail(`通常のファイル以外は追加できません: ${raw}`);
        if (!isSupportedWallpaperPath(target)) {
          return fail(`対応していない画像形式です: ${raw}（${wallpaperExtensions.join(" / ")} のみ）`);
        }
        let real;
        try {
          real = fs.realpathSync(target);
        } catch (error) {
          return fail(`ファイルの実体を確認できません (${raw}): ${error.message}`);
        }
        if (!isSupportedWallpaperPath(real)) {
          return fail(`対応していない画像形式です: ${raw}（実体が対応画像形式ではありません）`);
        }
        resolved.push(target);
      }
      return call("wallpaper.add", { paths: resolved, ...(name ? { name } : {}) }, 18000);
    }
    if (action === "select") {
      let id = "";
      let show = false;
      for (let i = 0; i < args.length; i++) {
        if (args[i] === "--show") show = true;
        else if (args[i].startsWith("--")) return fail(`不明なオプションです: ${args[i]}`);
        else if (!id) id = args[i];
        else return fail(`余分な引数です: ${args[i]}`);
      }
      if (!id) return fail("使い方: poem wallpaper select <id> [--show]");
      return call("wallpaper.select", { id, show });
    }
    if (action === "next") {
      if (args.length) return fail(`余分な引数です: ${args[0]}`);
      return call("wallpaper.next");
    }
    if (action === "prev") {
      if (args.length) return fail(`余分な引数です: ${args[0]}`);
      return call("wallpaper.prev");
    }
    if (action === "reorder") {
      if (!args.length) return fail("使い方: poem wallpaper reorder <id...>");
      return call("wallpaper.reorder", { ids: args });
    }
    if (action === "remove") {
      let id = "";
      let all = false;
      for (let i = 0; i < args.length; i++) {
        if (args[i] === "--all") all = true;
        else if (args[i].startsWith("--")) return fail(`不明なオプションです: ${args[i]}`);
        else if (!id) id = args[i];
        else return fail(`余分な引数です: ${args[i]}`);
      }
      if (all && id) return fail("--all と壁紙 ID は同時に指定できません");
      if (!all && !id) return fail("使い方: poem wallpaper remove <id|--all>");
      return call("wallpaper.remove", all ? { all: true } : { id });
    }
    if (action === "show") {
      if (args.length) return fail(`余分な引数です: ${args[0]}`);
      return call("wallpaper.show");
    }
    if (action === "hide") {
      if (args.length) return fail(`余分な引数です: ${args[0]}`);
      return call("wallpaper.hide");
    }
    if (action === "layout") {
      let id = "";
      const patch = {};
      for (let i = 0; i < args.length; i++) {
        const arg = args[i];
        if (arg === "--fit") {
          if (!args[i + 1]) return fail('--fit には "cover" または "contain" を指定してください');
          patch.fit = args[++i];
        } else if (arg === "--x" || arg === "--y") {
          const parsed = parseFiniteNumber(args[i + 1], arg);
          if (!parsed.ok) return fail(parsed.error);
          i++;
          patch[arg === "--x" ? "x" : "y"] = parsed.value;
        } else if (arg === "--center") {
          patch.x = 50;
          patch.y = 50;
        } else if (arg.startsWith("--")) {
          return fail(`不明なオプションです: ${arg}`);
        } else if (!id) {
          id = arg;
        } else {
          return fail(`余分な引数です: ${arg}`);
        }
      }
      if (!Object.keys(patch).length) {
        return fail("使い方: poem wallpaper layout [<id>] [--fit cover|contain] [--x 0..100] [--y 0..100] [--center]");
      }
      return call("wallpaper.layout", { ...(id ? { id } : {}), patch });
    }
    if (action === "slideshow") {
      const patch = {};
      let enableSeen = false;
      let disableSeen = false;
      for (let i = 0; i < args.length; i++) {
        const arg = args[i];
        if (arg === "--enable") {
          enableSeen = true;
          patch.enabled = true;
        } else if (arg === "--disable") {
          disableSeen = true;
          patch.enabled = false;
        } else if (arg === "--interval") {
          const parsed = parseFiniteNumber(args[i + 1], arg);
          if (!parsed.ok) return fail(parsed.error);
          i++;
          patch.interval = parsed.value;
        } else if (arg === "--unit") {
          if (!args[i + 1]) return fail('--unit には "seconds" または "minutes" を指定してください');
          patch.unit = args[++i];
        } else if (arg === "--order") {
          if (!args[i + 1]) return fail('--order には "sequential" または "random" を指定してください');
          patch.order = args[++i];
        } else {
          return fail(`不明なオプションです: ${arg}`);
        }
      }
      if (enableSeen && disableSeen) return fail("--enable と --disable は同時に指定できません");
      return call("wallpaper.slideshow", { patch });
    }
    return fail(`不明な wallpaper サブコマンド: ${action || "(なし)"} (list / add / select / next / prev / reorder / remove / show / hide / layout / slideshow)`);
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

  return fail(`不明なコマンドまたはファイルが見つかりません: ${group}（poem --help で一覧を確認してください）`);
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
