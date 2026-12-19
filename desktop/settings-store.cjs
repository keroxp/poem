const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { createHash, randomUUID } = require("node:crypto");

const fileMap = {
  settings: "settings.json",
  keybindings: "keybindings.json",
  notationRules: "notation-rules.json",
};

const statusFileName = "settings-status.json";
const watchedNames = new Set([...Object.values(fileMap), "themes"]);
const maxThemeFiles = 50;
const maxThemeReadBytes = 512 * 1024;

function sha256(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function themeIdFromFile(fileName) {
  const base = fileName.replace(/\.json$/i, "");
  if (base.startsWith("user-") || base.startsWith("user:")) return base;
  return `user:${base}`;
}

function themeFileFromId(id) {
  if (typeof id !== "string" || !id) throw new Error("Invalid theme id");
  const raw = id.startsWith("user:") ? id.slice(5) : id;
  const cleaned = raw.trim();
  if (!cleaned || /[\/\\<>:"|?*\0]/.test(cleaned) ||
      cleaned === "." || cleaned === ".." || cleaned.startsWith(".")) {
    throw new Error("Invalid theme id");
  }
  return /\.json$/i.test(cleaned) ? cleaned : `${cleaned}.json`;
}

async function atomicWrite(filePath, text) {
  const dir = path.dirname(filePath);
  await fsp.mkdir(dir, { recursive: true });
  const temp = path.join(dir, `.${path.basename(filePath)}-${randomUUID()}.tmp`);
  try {
    await fsp.writeFile(temp, text, { encoding: "utf8", mode: 0o600, flag: "wx" });
    await fsp.rename(temp, filePath);
  } finally {
    await fsp.rm(temp, { force: true }).catch(() => {});
  }
}

class SettingsStore {
  constructor(directory, options = {}) {
    this.directory = directory;
    this.themesDir = path.join(directory, "themes");
    this.statusPath = path.join(directory, statusFileName);
    this.appVersion = typeof options.appVersion === "string" ? options.appVersion : "";
    this.skillPath = typeof options.skillPath === "string" ? options.skillPath : "";
    this.mcpServerPath = typeof options.mcpServerPath === "string" ? options.mcpServerPath : "";
    this.debounceMs = typeof options.debounceMs === "number" ? options.debounceMs : 120;
    this.hashes = new Map();
    this.pending = Promise.resolve();
    this.rootWatcher = null;
    this.themesWatcher = null;
    this.timer = null;
    this.onChange = null;
    this.closed = false;
  }

  run(task) {
    const operation = this.pending.then(task);
    this.pending = operation.catch(() => {});
    return operation;
  }

  filePath(kind) {
    const name = fileMap[kind];
    if (!name) throw new Error(`Unknown settings kind: ${kind}`);
    return path.join(this.directory, name);
  }

  async readSlot(kind) {
    const target = this.filePath(kind);
    try {
      const text = await fsp.readFile(target, "utf8");
      return { exists: true, text, hash: sha256(text) };
    } catch (error) {
      if (error.code === "ENOENT") return { exists: false, text: null, hash: null };
      throw error;
    }
  }

  async readThemes() {
    let entries;
    try {
      entries = await fsp.readdir(this.themesDir, { withFileTypes: true });
    } catch (error) {
      if (error.code === "ENOENT") return [];
      throw error;
    }
    const files = entries
      .filter(entry => entry.isFile() && /\.json$/i.test(entry.name) && !entry.name.startsWith("."))
      .map(entry => entry.name)
      .sort((a, b) => a.localeCompare(b))
      .slice(0, maxThemeFiles);
    const items = [];
    for (const file of files) {
      const fullPath = path.join(this.themesDir, file);
      try {
        const stat = await fsp.stat(fullPath);
        const text = stat.size <= maxThemeReadBytes ? await fsp.readFile(fullPath, "utf8") : "";
        items.push({
          file,
          id: themeIdFromFile(file),
          size: stat.size,
          text,
          hash: stat.size <= maxThemeReadBytes ? sha256(text) : `oversize:${stat.size}`,
        });
      } catch (error) {
        if (error.code === "ENOENT") continue;
        throw error;
      }
    }
    return items;
  }

  async snapshot() {
    const [settings, keybindings, notationRules, themes] = await Promise.all([
      this.readSlot("settings"),
      this.readSlot("keybindings"),
      this.readSlot("notationRules"),
      this.readThemes(),
    ]);
    const nextHashes = new Map();
    if (settings.hash !== null) nextHashes.set("file:settings", settings.hash);
    if (keybindings.hash !== null) nextHashes.set("file:keybindings", keybindings.hash);
    if (notationRules.hash !== null) nextHashes.set("file:notationRules", notationRules.hash);
    for (const theme of themes) nextHashes.set(`theme:${theme.file}`, theme.hash);
    return {
      hashes: nextHashes,
      data: {
        settings: { exists: settings.exists, text: settings.text },
        keybindings: { exists: keybindings.exists, text: keybindings.text },
        notationRules: { exists: notationRules.exists, text: notationRules.text },
        themes: themes.map(({ file, id, size, text }) => ({ file, id, size, text })),
      },
    };
  }

  hasDiff(nextHashes) {
    if (nextHashes.size !== this.hashes.size) return true;
    for (const [key, value] of nextHashes) {
      if (this.hashes.get(key) !== value) return true;
    }
    return false;
  }

  async load() {
    return this.run(async () => {
      const { hashes, data } = await this.snapshot();
      this.hashes = hashes;
      return data;
    });
  }

  async saveFile(kind, text) {
    if (typeof text !== "string") throw new Error("Settings text must be a string");
    const target = this.filePath(kind);
    return this.run(async () => {
      const normalized = text.endsWith("\n") ? text : `${text}\n`;
      await atomicWrite(target, normalized);
      this.hashes.set(`file:${kind}`, sha256(normalized));
      return true;
    });
  }

  async saveTheme(id, sourceText) {
    if (typeof sourceText !== "string") throw new Error("Theme source must be a string");
    const file = themeFileFromId(id);
    const target = path.join(this.themesDir, file);
    return this.run(async () => {
      const normalized = sourceText.endsWith("\n") ? sourceText : `${sourceText}\n`;
      await atomicWrite(target, normalized);
      this.hashes.set(`theme:${file}`, sha256(normalized));
      this.ensureThemesWatcher();
      return { file, id: themeIdFromFile(file) };
    });
  }

  async deleteTheme(id) {
    const file = themeFileFromId(id);
    const target = path.join(this.themesDir, file);
    return this.run(async () => {
      await fsp.rm(target, { force: true });
      this.hashes.delete(`theme:${file}`);
      return true;
    });
  }

  async writeStatus(status) {
    if (!status || typeof status !== "object") throw new Error("Invalid status payload");
    return this.run(async () => {
      const payload = {
        version: 1,
        appVersion: this.appVersion,
        updatedAt: new Date().toISOString(),
        skillPath: this.skillPath,
        ...(this.mcpServerPath ? { mcpServerPath: this.mcpServerPath } : {}),
        ok: status.ok === true,
        files: status.files ?? {},
      };
      await atomicWrite(this.statusPath, `${JSON.stringify(payload, null, 2)}\n`);
      return true;
    });
  }

  scheduleCheck() {
    if (this.closed || !this.onChange) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.run(async () => {
        if (this.closed || !this.onChange) return;
        this.ensureThemesWatcher();
        const { hashes, data } = await this.snapshot();
        if (!this.hasDiff(hashes)) return;
        this.hashes = hashes;
        this.onChange(data);
      }).catch(error => console.error("Could not reload settings", error));
    }, this.debounceMs);
  }

  ensureThemesWatcher() {
    if (this.closed || this.themesWatcher) return;
    if (!fs.existsSync(this.themesDir)) return;
    try {
      this.themesWatcher = fs.watch(this.themesDir, (_eventType, filename) => {
        if (filename && filename.startsWith(".")) return;
        this.scheduleCheck();
      });
      this.themesWatcher.on("error", () => {
        this.themesWatcher?.close();
        this.themesWatcher = null;
      });
    } catch {
      this.themesWatcher = null;
    }
  }

  watch(onChange) {
    this.onChange = onChange;
    if (this.closed) return;
    fs.mkdirSync(this.directory, { recursive: true });
    if (!this.rootWatcher) {
      this.rootWatcher = fs.watch(this.directory, (_eventType, filename) => {
        if (!filename) {
          this.scheduleCheck();
          return;
        }
        if (filename === statusFileName || filename.startsWith(".")) return;
        if (watchedNames.has(filename)) this.scheduleCheck();
      });
      this.rootWatcher.on("error", error => console.error("Settings watcher error", error));
    }
    this.ensureThemesWatcher();
  }

  close() {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.rootWatcher?.close();
    this.rootWatcher = null;
    this.themesWatcher?.close();
    this.themesWatcher = null;
  }
}

module.exports = { SettingsStore, themeIdFromFile, themeFileFromId };
