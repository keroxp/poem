const { execFile } = require("node:child_process");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

function isPoemCliTarget(target) {
  if (typeof target !== "string" || !target) return false;
  const normalized = target.replace(/\\/g, "/");
  return /\/Contents\/Resources\/bin\/poem$/i.test(normalized) ||
    /\/resources\/bin\/poem(?:\.cmd)?$/i.test(normalized) ||
    /\/desktop\/bin\/poem(?:\.cmd)?$/i.test(normalized);
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

function hasControlChars(value) {
  return /[\0\r\n]/.test(String(value));
}

function appleScriptString(value) {
  if (hasControlChars(value)) throw new Error("制御文字を含むパスは処理できません");
  return `"${String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function runAdminShellMac(shellCommand) {
  return new Promise((resolve, reject) => {
    const script = `do shell script ${appleScriptString(shellCommand)} with administrator privileges`;
    execFile("/usr/bin/osascript", ["-e", script], { encoding: "utf8" }, (error, _stdout, stderr) => {
      if (!error) { resolve(); return; }
      const msg = String(stderr || error.message || "");
      if (msg.includes("User canceled") || msg.includes("(-128)")) {
        reject(Object.assign(new Error("キャンセルされました"), { code: "ECANCELED" }));
      } else {
        reject(new Error(msg.trim() || "管理者権限での実行に失敗しました"));
      }
    });
  });
}

function defaultTargetPath(platform = process.platform, home = os.homedir()) {
  if (platform === "darwin") return "/usr/local/bin/poem";
  if (platform === "win32") return path.join(process.env.LOCALAPPDATA || path.join(home, "AppData", "Local"), "Poem", "bin", "poem.cmd");
  return path.join(home, ".local", "bin", "poem");
}

class CliInstaller {
  constructor({ sourcePath = "", targetPath = defaultTargetPath(), platform = process.platform, runAdmin } = {}) {
    this.sourcePath = sourcePath;
    this.targetPath = targetPath;
    this.platform = platform;
    this.runAdmin = runAdmin || runAdminShellMac;
  }

  async status() {
    if (this.platform === "win32") {
      return {
        available: false,
        installed: false,
        state: "unavailable",
        targetPath: this.targetPath,
        sourcePath: this.sourcePath,
        currentTarget: null,
        reason: "Windows では GUI からの自動インストールに対応していません",
      };
    }
    const available = Boolean(this.sourcePath && !hasControlChars(this.sourcePath) && !hasControlChars(this.targetPath) && fs.existsSync(this.sourcePath));
    if (!available) {
      return {
        available: false,
        installed: false,
        state: "unavailable",
        targetPath: this.targetPath,
        sourcePath: this.sourcePath,
        currentTarget: null,
        reason: "パッケージ版アプリからのみインストールできます",
      };
    }

    let stat;
    try {
      stat = await fsp.lstat(this.targetPath);
    } catch (error) {
      if (error.code === "ENOENT") {
        return {
          available: true,
          installed: false,
          state: "not-installed",
          targetPath: this.targetPath,
          sourcePath: this.sourcePath,
          currentTarget: null,
        };
      }
      throw error;
    }

    if (stat.isSymbolicLink()) {
      const linkRaw = await fsp.readlink(this.targetPath);
      const resolvedLink = path.resolve(path.dirname(this.targetPath), linkRaw);
      const resolvedSource = path.resolve(this.sourcePath);
      if (resolvedLink === resolvedSource) {
        return {
          available: true,
          installed: true,
          state: "installed",
          targetPath: this.targetPath,
          sourcePath: this.sourcePath,
          currentTarget: resolvedLink,
        };
      }
      if (isPoemCliTarget(resolvedLink)) {
        return {
          available: true,
          installed: false,
          state: "other-poem",
          targetPath: this.targetPath,
          sourcePath: this.sourcePath,
          currentTarget: resolvedLink,
        };
      }
      return {
        available: true,
        installed: false,
        state: "conflict",
        targetPath: this.targetPath,
        sourcePath: this.sourcePath,
        currentTarget: resolvedLink,
        reason: `${this.targetPath} は別のコマンド（${resolvedLink}）を指しているため上書きできません`,
      };
    }

    return {
      available: true,
      installed: false,
      state: "conflict",
      targetPath: this.targetPath,
      sourcePath: this.sourcePath,
      currentTarget: null,
      reason: `${this.targetPath} には別のファイルが存在するため上書きできません`,
    };
  }

  async install() {
    const current = await this.status();
    if (!current.available) throw new Error(current.reason || "インストールできません");
    if (current.state === "conflict") throw new Error(current.reason);
    if (current.state === "installed") return current;

    const dir = path.dirname(this.targetPath);
    try {
      await fsp.mkdir(dir, { recursive: true });
      if (current.state === "other-poem") await fsp.unlink(this.targetPath);
      await fsp.symlink(this.sourcePath, this.targetPath);
    } catch (error) {
      if ((error.code === "EACCES" || error.code === "EPERM") && this.platform === "darwin") {
        const cmd = `mkdir -p ${shellQuote(dir)} && ln -sfn ${shellQuote(this.sourcePath)} ${shellQuote(this.targetPath)}`;
        await this.runAdmin(cmd);
      } else {
        throw error;
      }
    }
    return this.status();
  }

  async uninstall() {
    const current = await this.status();
    if (current.state === "not-installed" || current.state === "unavailable") return current;
    if (current.state === "conflict") throw new Error(current.reason);

    try {
      await fsp.unlink(this.targetPath);
    } catch (error) {
      if ((error.code === "EACCES" || error.code === "EPERM") && this.platform === "darwin") {
        await this.runAdmin(`rm -f ${shellQuote(this.targetPath)}`);
      } else {
        throw error;
      }
    }
    return this.status();
  }
}

module.exports = { CliInstaller, isPoemCliTarget };
