const { realpathSync, statSync } = require("node:fs");
const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const uuidPattern = /^[0-9a-f-]{36}$/;

const wallpaperMimeByExt = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".bmp": "image/bmp",
};

const defaultCliWallpaperLimits = {
  maxFiles: 20,
  maxFileBytes: 50 * 1024 * 1024,
  maxTotalBytes: 100 * 1024 * 1024,
};

function wallpaperMimeOf(filePath) {
  return wallpaperMimeByExt[path.extname(filePath).toLowerCase()] || null;
}

async function readCliWallpaperFiles(paths, name = "", limits = defaultCliWallpaperLimits) {
  const list = Array.isArray(paths) ? paths : [];
  if (!list.length) return { ok: false, error: "追加する壁紙ファイルを指定してください" };
  const maxFiles = limits.maxFiles ?? defaultCliWallpaperLimits.maxFiles;
  const maxFileBytes = limits.maxFileBytes ?? defaultCliWallpaperLimits.maxFileBytes;
  const maxTotalBytes = limits.maxTotalBytes ?? defaultCliWallpaperLimits.maxTotalBytes;
  if (list.length > maxFiles) {
    return { ok: false, error: `一度に追加できる壁紙は ${maxFiles} 枚までです` };
  }
  const customName = typeof name === "string" ? name.trim() : "";
  if (customName && list.length > 1) {
    return { ok: false, error: "--name は1ファイルずつ追加するときだけ指定できます" };
  }
  const files = [];
  let totalBytes = 0;
  for (const raw of list) {
    if (typeof raw !== "string" || !raw) return { ok: false, error: "不正なファイルパスです" };
    const target = path.resolve(raw);
    let stat;
    try {
      stat = statSync(target);
    } catch (error) {
      if (error.code === "ENOENT") return { ok: false, error: `ファイルが見つかりません: ${target}` };
      return { ok: false, error: `ファイルを確認できません: ${target}` };
    }
    if (stat.isDirectory()) return { ok: false, error: `ディレクトリは追加できません: ${target}` };
    if (!stat.isFile()) return { ok: false, error: `通常のファイル以外は追加できません: ${target}` };
    const mime = wallpaperMimeOf(target);
    if (!mime) {
      return { ok: false, error: `対応していない画像形式です: ${target}（png / jpg / jpeg / gif / webp / avif / bmp のみ）` };
    }
    let real;
    try {
      real = realpathSync(target);
    } catch {
      return { ok: false, error: `ファイルの実体を確認できません: ${target}` };
    }
    const realMime = wallpaperMimeOf(real);
    if (!realMime) {
      return { ok: false, error: `対応していない画像形式です: ${target}（実体が対応画像形式ではありません）` };
    }
    let realStat;
    try {
      realStat = statSync(real);
    } catch {
      return { ok: false, error: `ファイルの実体を確認できません: ${target}` };
    }
    if (!realStat.isFile()) return { ok: false, error: `通常のファイル以外は追加できません: ${target}` };
    if (realStat.size > maxFileBytes) {
      return { ok: false, error: `ファイルサイズが大きすぎます (${target}): 上限 ${Math.floor(maxFileBytes / (1024 * 1024))}MB` };
    }
    totalBytes += realStat.size;
    if (totalBytes > maxTotalBytes) {
      return { ok: false, error: `合計ファイルサイズが大きすぎます: 上限 ${Math.floor(maxTotalBytes / (1024 * 1024))}MB` };
    }
    let buf;
    try {
      buf = await fs.readFile(real);
    } catch (error) {
      return { ok: false, error: `ファイルを読み込めません (${target}): ${error.message}` };
    }
    files.push({
      bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
      type: realMime,
      name: customName || path.basename(target),
      fileName: path.basename(real),
    });
  }
  return { ok: true, files };
}

function dataUrl(bytes, type) {
  return `data:${type || "application/octet-stream"};base64,${bytes.toString("base64")}`;
}

function sanitizeName(name) {
  return typeof name === "string" ? name.trim().slice(0, 120) : "";
}

function normalizeRecord(raw) {
  if (!raw || typeof raw !== "object") throw new Error("Invalid wallpaper record");
  // 旧形式（単一壁紙: { file, type }）を複数形式へ読み替える。
  if (!("version" in raw) && "file" in raw) {
    if (!(raw.file === null || (typeof raw.file === "string" && uuidPattern.test(raw.file))) || typeof raw.type !== "string") {
      throw new Error("Invalid wallpaper record");
    }
    return {
      version: 2,
      active: raw.file,
      items: raw.file ? [{ id: raw.file, type: raw.type, name: "" }] : [],
    };
  }
  if (raw.version !== 2 || !Array.isArray(raw.items)) throw new Error("Invalid wallpaper record");
  const seen = new Set();
  const items = [];
  for (const item of raw.items) {
    if (!item || typeof item !== "object" || typeof item.id !== "string" || !uuidPattern.test(item.id) || typeof item.type !== "string") {
      throw new Error("Invalid wallpaper record");
    }
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    items.push({ id: item.id, type: item.type, name: sanitizeName(item.name) });
  }
  const active = raw.active === null || raw.active === undefined
    ? null
    : (typeof raw.active === "string" && seen.has(raw.active) ? raw.active : (items[0]?.id ?? null));
  return { version: 2, active, items };
}

class Wallpaper {
  constructor(directory) {
    this.directory = path.join(directory, "wallpaper");
    this.current = path.join(this.directory, "current.json");
  }
  async record() {
    let text;
    try { text = await fs.readFile(this.current, "utf8"); }
    catch (error) { if (error.code === "ENOENT") return { version: 2, active: null, items: [] }; throw error; }
    return normalizeRecord(JSON.parse(text));
  }
  async publish(record) {
    const temporary = path.join(this.directory, `current-${randomUUID()}.tmp`);
    try {
      await fs.writeFile(temporary, JSON.stringify(record), { mode: 0o600, flag: "wx" });
      await fs.rename(temporary, this.current);
    } finally { await fs.rm(temporary, { force: true }).catch(() => {}); }
  }
  async removeFile(id) {
    // 公開済みの状態は、古いファイルの掃除に失敗しても維持する。
    if (id) await fs.rm(path.join(this.directory, id), { force: true }).catch(() => {});
  }
  async list() {
    const record = await this.record();
    const items = [];
    for (const item of record.items) {
      try {
        const bytes = await fs.readFile(path.join(this.directory, item.id));
        items.push({ id: item.id, name: item.name, url: dataUrl(bytes, item.type) });
      } catch (error) {
        if (error.code === "ENOENT") continue;
        throw error;
      }
    }
    const active = items.some(item => item.id === record.active) ? record.active : (items[0]?.id ?? null);
    return { items, active };
  }
  async add(bytes, type = "", name = "") {
    const url = dataUrl(bytes, type);
    const label = sanitizeName(name);
    await fs.mkdir(this.directory, { recursive: true });
    let previous = { version: 2, active: null, items: [] };
    try { previous = await this.record(); } catch { /* 壊れた設定も画像の追加で修復する。 */ }
    const id = randomUUID();
    const image = path.join(this.directory, id);
    let published = false;
    try {
      await fs.writeFile(image, bytes, { mode: 0o600, flag: "wx" });
      // 元データはそのまま保存し、一覧と選択中の組を一度のrenameで切り替える。
      const next = {
        version: 2,
        active: id,
        items: [...previous.items, { id, type, name: label }],
      };
      await this.publish(next);
      published = true;
    } finally { if (!published) await fs.rm(image, { force: true }).catch(() => {}); }
    return { id, name: label, url };
  }
  async select(id) {
    if (typeof id !== "string" || !uuidPattern.test(id)) throw new Error("Invalid wallpaper id");
    const record = await this.record();
    if (!record.items.some(item => item.id === id)) throw new Error("Wallpaper not found");
    if (record.active !== id) {
      await this.publish({ ...record, active: id });
    }
    return id;
  }
  async reorder(ids) {
    if (!Array.isArray(ids) || ids.some(id => typeof id !== "string" || !uuidPattern.test(id))) {
      throw new Error("Invalid wallpaper order");
    }
    const record = await this.record();
    const byId = new Map(record.items.map(item => [item.id, item]));
    if (ids.length !== byId.size || new Set(ids).size !== byId.size || ids.some(id => !byId.has(id))) {
      throw new Error("Wallpaper order does not match items");
    }
    const unchanged = record.items.every((item, index) => item.id === ids[index]);
    if (!unchanged) {
      await this.publish({ ...record, items: ids.map(id => byId.get(id)) });
    }
    return ids;
  }
  async remove(id) {
    await fs.mkdir(this.directory, { recursive: true });
    let previous;
    try { previous = await this.record(); } catch { previous = { version: 2, active: null, items: [] }; }
    if (id === undefined) {
      // 引数なしの削除は全削除（旧API互換）。
      await this.publish({ version: 2, active: null, items: [] });
      for (const item of previous.items) await this.removeFile(item.id);
      return { active: null };
    }
    if (typeof id !== "string" || !uuidPattern.test(id)) throw new Error("Invalid wallpaper id");
    const index = previous.items.findIndex(item => item.id === id);
    if (index < 0) return { active: previous.active };
    const items = previous.items.filter(item => item.id !== id);
    const active = previous.active === id
      ? (items[Math.min(index, items.length - 1)]?.id ?? null)
      : previous.active;
    // 削除を先に確定し、掃除に失敗しても画像を復活させない。
    await this.publish({ version: 2, active, items });
    await this.removeFile(id);
    return { active };
  }
  // 旧API互換（read / save）
  async read() {
    const { items, active } = await this.list();
    return items.find(item => item.id === active)?.url ?? null;
  }
  async save(bytes, type = "", name = "") {
    return (await this.add(bytes, type, name)).url;
  }
}

module.exports = { Wallpaper, wallpaperMimeOf, readCliWallpaperFiles, defaultCliWallpaperLimits };
