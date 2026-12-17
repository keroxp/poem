const { createHash, randomUUID } = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");

const maxFileBytes = 20 * 1024 * 1024; // 20MB

const sha256 = buffer => createHash("sha256").update(buffer).digest("hex");

function detectEol(text) {
  const index = text.indexOf("\n");
  return index > 0 && text[index - 1] === "\r" ? "\r\n" : "\n";
}

function normalizeText(text) {
  return text.replace(/\r\n/g, "\n");
}

function applyEol(text, eol) {
  return eol === "\r\n" ? text.replace(/\r?\n/g, "\r\n") : text.replace(/\r\n/g, "\n");
}

function externalFormat(filePath) {
  if (typeof filePath !== "string") return null;
  if (/\.poem$/i.test(filePath)) return "poem";
  return /\.(?:md|markdown)$/i.test(filePath) ? "markdown" : null;
}

/**
 * ユーザーが明示的に開いた外部ファイルのセッション管理。
 * レンダラーへはセッション限定の ID だけを渡し、任意パスの読み書きを許さない。
 */
class ExternalFiles {
  constructor() {
    this.entries = new Map();
    this.byPath = new Map();
    this.tail = Promise.resolve();
  }

  run(task) {
    const next = this.tail.then(task, task);
    this.tail = next.catch(() => {});
    return next;
  }

  has(id) {
    return this.entries.has(id);
  }

  path(id) {
    return this.entries.get(id)?.filePath;
  }

  clear() {
    this.entries.clear();
    this.byPath.clear();
  }

  async openPath(filePath) {
    if (!externalFormat(filePath)) throw new Error("Unsupported or mismatched file format");
    const canonical = await fs.realpath(filePath);
    if (externalFormat(canonical) !== externalFormat(filePath)) throw new Error("Unsupported or mismatched file format");
    const stat = await fs.stat(canonical);
    if (!stat.isFile()) throw new Error("Not a regular file");
    if (stat.size > maxFileBytes) throw new Error("File is too large");

    const existingId = this.byPath.get(canonical);
    if (existingId && this.entries.has(existingId)) {
      const existing = this.entries.get(existingId);
      return {
        id: existing.id,
        name: existing.name,
        path: existing.filePath,
        text: existing.lastText,
      };
    }

    const raw = await fs.readFile(canonical);
    const decoded = raw.toString("utf8");
    const eol = detectEol(decoded);
    // Poem は混在した改行コードをパーサーで検出するため、そのまま渡す。
    const text = externalFormat(canonical) === "poem" ? decoded : normalizeText(decoded);
    const id = `external:${randomUUID()}`;
    const name = path.basename(canonical);
    const entry = { id, filePath: canonical, name, eol, hash: sha256(raw), lastText: text };
    this.entries.set(id, entry);
    this.byPath.set(canonical, id);
    return { id, name, path: canonical, text };
  }

  async writeAtomic(filePath, buffer) {
    const dir = path.dirname(filePath);
    const tmp = path.join(dir, `.poem-external-${randomUUID()}.tmp`);
    let mode;
    try {
      mode = (await fs.stat(filePath)).mode;
    } catch {}
    await fs.writeFile(tmp, buffer, mode !== undefined ? { mode } : undefined);
    try {
      await fs.rename(tmp, filePath);
    } catch (error) {
      await fs.unlink(tmp).catch(() => {});
      throw error;
    }
  }

  async save(id, text, force = false) {
    const entry = this.entries.get(id);
    if (!entry) throw new Error("Unknown external file");
    if (typeof text !== "string") throw new Error("Invalid text");

    if (!force) {
      try {
        const disk = await fs.readFile(entry.filePath);
        if (sha256(disk) !== entry.hash) return { conflict: true };
      } catch (error) {
        if (error?.code !== "ENOENT") throw error;
      }
    }

    const output = Buffer.from(applyEol(text, entry.eol), "utf8");
    await this.writeAtomic(entry.filePath, output);
    entry.hash = sha256(output);
    entry.lastText = text;
    return { saved: true, name: entry.name, path: entry.filePath };
  }

  async saveAs(id, targetPath, text) {
    const entry = this.entries.get(id);
    if (!entry) throw new Error("Unknown external file");
    if (externalFormat(targetPath) !== externalFormat(entry.filePath)) throw new Error("Unsupported or mismatched file format");
    if (typeof text !== "string") throw new Error("Invalid text");

    // 既存ファイルまたはシンボリックリンクが保存先の場合、実体も同じ形式かつ別タブ未開放であることを確認する。
    let resolvedTarget;
    try {
      resolvedTarget = await fs.realpath(targetPath);
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
      const resolvedDir = await fs.realpath(path.dirname(targetPath));
      resolvedTarget = path.join(resolvedDir, path.basename(targetPath));
    }
    if (externalFormat(resolvedTarget) !== externalFormat(entry.filePath)) throw new Error("Unsupported or mismatched file format");
    const existingOwner = this.byPath.get(resolvedTarget);
    if (existingOwner && existingOwner !== id && this.entries.has(existingOwner)) {
      throw new Error("Target file is already open in another tab");
    }

    const output = Buffer.from(applyEol(text, entry.eol), "utf8");
    await this.writeAtomic(resolvedTarget, output);
    const canonical = await fs.realpath(resolvedTarget);
    if (this.byPath.get(entry.filePath) === id) this.byPath.delete(entry.filePath);
    entry.filePath = canonical;
    entry.name = path.basename(canonical);
    entry.hash = sha256(output);
    entry.lastText = text;
    this.byPath.set(canonical, id);
    return { saved: true, name: entry.name, path: canonical };
  }

  close(id) {
    const entry = this.entries.get(id);
    if (!entry) return false;
    this.entries.delete(id);
    if (this.byPath.get(entry.filePath) === id) this.byPath.delete(entry.filePath);
    return true;
  }
}

module.exports = { ExternalFiles, externalFormat };
