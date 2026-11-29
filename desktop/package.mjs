import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { packager } from "@electron/packager";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = realpathSync(path.join(here, ".."));
const web = path.join(root, "web-editor");
const destination = path.join(root, ".build", "electron");
const manifest = JSON.parse(readFileSync(path.join(here, "package.json"), "utf8"));
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const args = process.argv.slice(2);
if (args.length && args.length !== 7) throw new Error("Use npm run package, or the repository build script.");

let [name, bundleId, worktreeId, branch, commit, dirty, iconLabel] = args;
if (!args.length) {
  worktreeId = createHash("sha256").update(root).digest("hex").slice(0, 16);
  name = `Narrative Electron [${worktreeId.slice(0, 4)}]`;
  bundleId = `local.narrative.prototype.wt-${worktreeId}.electron`;
  const ref = git("rev-parse", "--abbrev-ref", "HEAD");
  branch = ref === "HEAD" ? "detached HEAD" : ref;
  commit = git("rev-parse", "--short=12", "HEAD");
  dirty = String(Boolean(git("status", "--porcelain")));
  iconLabel = worktreeId.slice(0, 4).toUpperCase();
}

execFileSync(process.execPath, [process.env.npm_execpath, "--prefix", web, "run", "build"], { stdio: "inherit" });
mkdirSync(destination, { recursive: true });
const staging = mkdtempSync(path.join(destination, ".staging-"));
let preserveStaging = false;

try {
  const appDir = path.join(staging, "source");
  mkdirSync(appDir);
  for (const file of ["main.cjs", "preload.cjs"]) cpSync(path.join(here, file), path.join(appDir, file));
  cpSync(path.join(web, "dist"), path.join(appDir, "renderer"), { recursive: true });
  writeFileSync(path.join(appDir, "package.json"), JSON.stringify({
    name: manifest.name, version: manifest.version, main: "main.cjs",
  }));
  writeFileSync(path.join(appDir, "build-info.json"), JSON.stringify({
    name, worktreeId, branch, commit, dirty: dirty === "true",
  }));

  const mac = process.platform === "darwin";
  const icon = path.join(staging, "Narrative.icns");
  if (mac) {
    const iconSet = path.join(staging, "Narrative.iconset");
    execFileSync("swift", [path.join(root, "scripts", "AppIcon.swift"), iconSet,
      worktreeId, iconLabel ? `E${iconLabel.slice(-3)}` : "E"], { stdio: "inherit" });
    execFileSync("iconutil", ["-c", "icns", iconSet, "-o", icon], { stdio: "inherit" });
  }

  const [packed] = await packager({
    dir: appDir,
    out: path.join(staging, "output"),
    name,
    executableName: "NarrativeElectron",
    appBundleId: bundleId,
    appVersion: manifest.version,
    electronVersion: manifest.devDependencies.electron,
    asar: true,
    quiet: true,
    prune: false,
    ...(mac ? {
      icon,
      osxSign: {
        identity: "-",
        identityValidation: false,
        continueOnError: false,
        preEmbedProvisioningProfile: false,
        // Local ad-hoc builds have no Team ID for Hardened Runtime library validation.
        optionsForFile: () => ({ hardenedRuntime: false, entitlements: ["com.apple.security.cs.allow-jit"] }),
      },
    } : {}),
  });
  const output = path.join(destination, path.basename(packed));
  const previous = path.join(staging, "previous");
  const hasPrevious = existsSync(output);
  if (hasPrevious) renameSync(output, previous);
  try {
    renameSync(packed, output);
  } catch (error) {
    if (hasPrevious) {
      try { renameSync(previous, output); }
      catch { preserveStaging = true; console.error(`Previous build is at ${previous}`); }
    }
    throw error;
  }
  console.log(mac ? path.join(output, `${name}.app`) : output);
} finally {
  if (!preserveStaging) rmSync(staging, { recursive: true, force: true });
}
