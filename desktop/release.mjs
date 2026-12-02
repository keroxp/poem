// 配布用のビルド。実行中のOS向けのインストーラを .build/release/ に作る。
// 使い方: npm --prefix desktop run release [-- --publish always]
// --publish always を付けると GitHub Releases の下書きに成果物を上げる(GH_TOKEN が必要)。
// macOS は署名の証明書がなければアドホック署名になる(配布先では右クリック→「開く」が必要)。
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { build } from "electron-builder";
import { buildEditor, git, here, manifest, root, stageApp } from "./stage.mjs";

const { values } = parseArgs({ options: { publish: { type: "string", default: "never" } } });
if (!["always", "never"].includes(values.publish)) throw new Error("--publish は always か never を指定してください");

// 公開するのは、desktop/package.json の版と同じ名前のタグが付いた、未変更のコミットだけ。
const versionTag = `v${manifest.version}`;
const tag = git("tag", "--points-at", "HEAD").split("\n").includes(versionTag) ? versionTag : undefined;
const dirty = Boolean(git("status", "--porcelain"));
if (values.publish === "always") {
  if (!tag) throw new Error(`HEAD にタグ ${versionTag} が付いていないため公開できません`);
  if (dirty) throw new Error("未コミットの変更があるため公開できません");
}

const assets = path.join(here, "assets");
const signed = Boolean(process.env.CSC_LINK || process.env.CSC_NAME);
mkdirSync(path.join(root, ".build"), { recursive: true });
const staging = mkdtempSync(path.join(root, ".build", ".release-"));

try {
  buildEditor();
  const appDir = path.join(staging, "app");
  // worktreeId が空なので、主チェックアウトの main と同じ通常版の保存先を使う。
  stageApp(appDir, {
    name: "Poem",
    worktreeId: "",
    branch: tag ?? git("rev-parse", "--abbrev-ref", "HEAD"),
    commit: git("rev-parse", "--short=12", "HEAD"),
    dirty,
  });

  await build({
    publish: values.publish,
    config: {
      appId: "io.github.keroxp.poem",
      productName: "Poem",
      copyright: "Copyright © keroxp",
      electronVersion: manifest.devDependencies.electron,
      directories: { app: appDir, output: path.join(root, ".build", "release"), buildResources: assets },
      asar: true,
      npmRebuild: false,
      artifactName: "Poem-${version}-${os}-${arch}.${ext}",
      mac: {
        target: [{ target: "dmg", arch: ["arm64", "x64"] }, { target: "zip", arch: ["arm64", "x64"] }],
        category: "public.app-category.productivity",
        icon: path.join(assets, "Poem.icns"),
        // 証明書がない間はアドホック署名。Hardened Runtime はTeam IDのない署名では使えない。
        ...(signed ? { hardenedRuntime: true } : { identity: "-", hardenedRuntime: false }),
      },
      dmg: { artifactName: "Poem-${version}-mac-${arch}.${ext}" },
      win: {
        target: [{ target: "nsis", arch: ["x64", "arm64"] }],
        icon: path.join(assets, "poem.ico"),
      },
      nsis: { artifactName: "Poem-${version}-win-${arch}-setup.${ext}" },
      ...(process.platform === "linux" ? { extraResources: [{ from: path.join(assets, "poem.png"), to: "poem.png" }] } : {}),
      linux: {
        target: [{ target: "AppImage", arch: ["x64", "arm64"] }],
        icon: path.join(assets, "poem.png"),
        executableName: "poem",
        category: "Office",
        synopsis: "文章編集アプリ",
      },
      publish: { provider: "github", owner: "keroxp", repo: "poem", releaseType: "draft" },
    },
  });
} finally {
  rmSync(staging, { recursive: true, force: true });
}
