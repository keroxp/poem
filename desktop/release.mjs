// 配布用のビルド。実行中のOS向けのインストーラを .build/release/ に作る。
// 使い方: npm --prefix desktop run release [-- --publish always] [-- --allow-unsigned]
// --publish always を付けると GitHub Releases の下書きに成果物を上げる(GH_TOKEN が必要)。
// 署名と公証は環境変数で指定する(desktop/README.md の「署名と公証」)。証明書がなければ
// macOS はアドホック署名、Windows は未署名になる。未署名の公開には --allow-unsigned が要る。
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { build } from "electron-builder";
import { buildEditor, git, here, manifest, root, stageApp, writeLicenses } from "./stage.mjs";

const { values } = parseArgs({ options: {
  publish: { type: "string", default: "never" },
  "allow-unsigned": { type: "boolean", default: false },
} });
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
const env = process.env;
const mac = process.platform === "darwin";
const windows = process.platform === "win32";
// electron-builder が読む環境変数。Windows は WIN_CSC_LINK を優先し、なければ CSC_LINK を使う。
const signed = mac ? Boolean(env.CSC_LINK || env.CSC_NAME)
  : windows ? Boolean(env.WIN_CSC_LINK || env.CSC_LINK)
  : true;
const notarized = Boolean(env.APPLE_ID || env.APPLE_API_KEY || env.APPLE_KEYCHAIN_PROFILE);
if (values.publish === "always" && !values["allow-unsigned"]) {
  if (!signed) throw new Error("署名の証明書が指定されていないため公開できません(未署名で公開するなら --allow-unsigned)");
  if (mac && !notarized) throw new Error("公証の資格情報が指定されていないため公開できません(未公証で公開するなら --allow-unsigned)");
}
if (!signed) console.warn(mac ? "証明書がないためアドホック署名でビルドします" : "証明書がないため署名せずにビルドします");
else if (mac && !notarized) console.warn("公証の資格情報がないため、公証せずにビルドします");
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
  const licenses = path.join(staging, "licenses");
  writeLicenses(licenses);

  await build({
    publish: values.publish,
    config: {
      appId: "io.github.keroxp.poem",
      productName: "Poem",
      copyright: `Copyright © ${manifest.author}`,
      electronVersion: manifest.devDependencies.electron,
      directories: { app: appDir, output: path.join(root, ".build", "release"), buildResources: assets },
      asar: true,
      npmRebuild: false,
      // 証明書の指定を誤ると electron-builder は警告だけで未署名のまま続けるので、公開時は失敗させる。
      forceCodeSigning: values.publish === "always" && !values["allow-unsigned"],
      // GitHub への公開設定があると、自動更新用の app-update.yml が同梱される。自動更新はないので、
      // 署名の前(利用者の afterPack は electron-builder 自身の処理の後に走る)に取り除く。
      // macOS・Windows で効く。Linux の AppImage はターゲットのビルド中に書くので残る。
      afterPack: ({ packager, appOutDir }) => rm(path.join(packager.getResourcesDir(appOutDir), "app-update.yml"), { force: true }),
      // Electron の言語リソースは、アプリの表示に合わせて日本語と英語だけを同梱する。
      electronLanguages: ["ja", "en", "en-US"],
      extraResources: [
        { from: licenses, to: "licenses" },
        ...(process.platform === "linux" ? [{ from: path.join(assets, "poem.png"), to: "poem.png" }] : []),
      ],
      artifactName: "Poem-${version}-${os}-${arch}.${ext}",
      mac: {
        // 自動更新はないので、更新用の zip は作らない。
        target: [{ target: "dmg", arch: ["arm64", "x64"] }],
        category: "public.app-category.productivity",
        icon: path.join(assets, "Poem.icns"),
        // 証明書がない間はアドホック署名。Hardened Runtime はTeam IDのない署名では使えない。
        // Developer ID で署名するときは Hardened Runtime を有効にし、公証の資格情報があれば公証する。
        ...(signed ? {
          hardenedRuntime: true,
          entitlements: path.join(assets, "entitlements.mac.plist"),
          entitlementsInherit: path.join(assets, "entitlements.mac.plist"),
          notarize: notarized,
        } : { identity: "-", hardenedRuntime: false, notarize: false }),
      },
      dmg: { artifactName: "Poem-${version}-mac-${arch}.${ext}", writeUpdateInfo: false },
      win: {
        target: [{ target: "nsis", arch: ["x64", "arm64"] }],
        icon: path.join(assets, "poem.ico"),
      },
      nsis: { artifactName: "Poem-${version}-win-${arch}-setup.${ext}", differentialPackage: false },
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
