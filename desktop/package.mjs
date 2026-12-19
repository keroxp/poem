import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { release } from "node:os";
import path from "node:path";
import { packager } from "@electron/packager";
import { buildEditor, git, here, manifest, root, stageApp, stageMcp, stageSkills } from "./stage.mjs";

const mac = process.platform === "darwin";
const windows = process.platform === "win32";
const linux = process.platform === "linux";
const destination = path.join(root, ".build", ...(mac ? [] : ["electron"]));
const args = process.argv.slice(2);
if (args.length && args.length !== 7) throw new Error("Use pnpm run package, or the repository build script.");

let [name, bundleId, worktreeId, branch, commit, dirty, iconLabel] = args;
if (!args.length) {
  worktreeId = createHash("sha256").update(root).digest("hex").slice(0, 16);
  name = `Poem [${worktreeId.slice(0, 4)}]`;
  bundleId = `com.keroxp.poem.wt-${worktreeId}`;
  const ref = git("rev-parse", "--abbrev-ref", "HEAD");
  branch = ref === "HEAD" ? "detached HEAD" : ref;
  commit = git("rev-parse", "--short=12", "HEAD");
  dirty = String(Boolean(git("status", "--porcelain")));
  iconLabel = worktreeId.slice(0, 4).toUpperCase();
}

function prepareMacIcon(staging) {
  const icon = path.join(staging, "Poem.icns");
  if (worktreeId) {
    const iconSet = path.join(staging, "Poem.iconset");
    execFileSync(path.join(root, "scripts", "macos-tools.sh"), ["icon", iconSet, worktreeId, iconLabel],
      { stdio: "inherit" });
    execFileSync("iconutil", ["-c", "icns", iconSet, "-o", icon], { stdio: "inherit" });
    return icon;
  }

  const assets = path.join(here, "assets");
  cpSync(path.join(assets, "Poem.icns"), icon);
  const sdk = spawnSync("xcrun", ["--sdk", "macosx", "--show-sdk-version"], { encoding: "utf8" });
  const hasComposerSupport = Number.parseInt(release(), 10) >= 25
    && sdk.status === 0 && Number.parseInt(sdk.stdout, 10) >= 26
    && spawnSync("xcrun", ["--find", "actool"]).status === 0;
  if (hasComposerSupport) {
    // Electron Packager picks up the .icon alongside the .icns and compiles Assets.car.
    cpSync(path.join(assets, "Poem-AppIcon.icon"), path.join(staging, "Poem.icon"), { recursive: true });
  }
  return icon;
}

// ワークツリー版(識別子あり)は、通常版と区別して DEV ビルドにする。
buildEditor(Boolean(worktreeId));
mkdirSync(destination, { recursive: true });
const staging = mkdtempSync(path.join(destination, ".staging-"));
let preserveStaging = false;

try {
  const appDir = path.join(staging, "source");
  stageApp(appDir, { name, worktreeId, branch, commit, dirty: dirty === "true" });
  const skillsDir = stageSkills(path.join(staging, "skills"));
  const mcpDir = stageMcp(path.join(staging, "mcp"));
  const extraResource = linux
    ? [path.join(here, "assets", "poem.png"), skillsDir, mcpDir]
    : [skillsDir, mcpDir];

  const [packed] = await packager({
    dir: appDir,
    out: path.join(staging, "output"),
    name,
    executableName: "Poem",
    appBundleId: bundleId,
    appVersion: manifest.version,
    electronVersion: manifest.devDependencies.electron,
    asar: true,
    quiet: true,
    prune: false,
    ...(mac ? {
      icon: prepareMacIcon(staging),
      // 未指定だと macOS が英語として扱うため、システム言語に合わせて標準メニューなどを日本語にする。
      extendInfo: {
        CFBundleDevelopmentRegion: "ja",
        CFBundleLocalizations: ["ja", "en"],
        CFBundleDocumentTypes: [{
          CFBundleTypeName: "Poem Document",
          CFBundleTypeRole: "Editor",
          LSHandlerRank: "Alternate",
          CFBundleTypeExtensions: ["poem"],
        }, {
          CFBundleTypeName: "Markdown Document",
          CFBundleTypeRole: "Editor",
          LSHandlerRank: "Alternate",
          CFBundleTypeExtensions: ["md", "markdown"],
        }],
      },
      osxSign: {
        identity: "-",
        identityValidation: false,
        continueOnError: false,
        preEmbedProvisioningProfile: false,
        // Local ad-hoc builds have no Team ID for Hardened Runtime library validation.
        optionsForFile: () => ({ hardenedRuntime: false, entitlements: ["com.apple.security.cs.allow-jit"] }),
      },
    } : {}),
    ...(windows ? { icon: path.join(here, "assets", "poem.ico") } : {}),
    extraResource,
  });
  const artifact = mac ? path.join(packed, `${name}.app`) : packed;
  const output = path.join(destination, path.basename(artifact));
  const previous = path.join(staging, "previous");
  const hasPrevious = existsSync(output);
  if (hasPrevious) renameSync(output, previous);
  try {
    renameSync(artifact, output);
  } catch (error) {
    if (hasPrevious) {
      try { renameSync(previous, output); }
      catch { preserveStaging = true; console.error(`Previous build is at ${previous}`); }
    }
    throw error;
  }
  console.log(output);
} finally {
  if (!preserveStaging) rmSync(staging, { recursive: true, force: true });
}
