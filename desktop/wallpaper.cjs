const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

function dataUrl(bytes, type) { return `data:${type || "application/octet-stream"};base64,${bytes.toString("base64")}`; }

class Wallpaper {
  constructor(directory) {
    this.directory = path.join(directory, "wallpaper");
    this.current = path.join(this.directory, "current.json");
  }
  async record() {
    let text;
    try { text = await fs.readFile(this.current, "utf8"); }
    catch (error) { if (error.code === "ENOENT") return undefined; throw error; }
    const record = JSON.parse(text);
    if (!record || !(record.file === null || (typeof record.file === "string" && /^[0-9a-f-]{36}$/.test(record.file))) || typeof record.type !== "string") {
      throw new Error("Invalid wallpaper record");
    }
    return record;
  }
  async read() {
    const record = await this.record();
    return record?.file ? dataUrl(await fs.readFile(path.join(this.directory, record.file)), record.type) : null;
  }
  async publish(record) {
    const temporary = path.join(this.directory, `current-${randomUUID()}.tmp`);
    try {
      await fs.writeFile(temporary, JSON.stringify(record), { mode: 0o600, flag: "wx" });
      await fs.rename(temporary, this.current);
    } finally { await fs.rm(temporary, { force: true }).catch(() => {}); }
  }
  async cleanup(previous) {
    // 公開済みの状態は、古いファイルの掃除に失敗しても維持する。
    if (previous?.file) await fs.rm(path.join(this.directory, previous.file), { force: true }).catch(() => {});
  }
  async save(bytes, type = "") {
    const url = dataUrl(bytes, type);
    await fs.mkdir(this.directory, { recursive: true });
    let previous;
    try { previous = await this.record(); } catch { /* 壊れた設定も画像の選び直しで修復する。 */ }
    const name = randomUUID();
    const image = path.join(this.directory, name);
    let published = false;
    try {
      await fs.writeFile(image, bytes, { mode: 0o600, flag: "wx" });
      // 元データはそのまま保存し、画像とMIMEの組を一度のrenameで切り替える。
      await this.publish({ file: name, type });
      published = true;
    } finally { if (!published) await fs.rm(image, { force: true }).catch(() => {}); }
    await this.cleanup(previous);
    return url;
  }
  async remove() {
    await fs.mkdir(this.directory, { recursive: true });
    let previous;
    try { previous = await this.record(); } catch { /* 壊れた設定も削除できる。 */ }
    // 削除を先に確定し、掃除に失敗しても画像を復活させない。
    await this.publish({ file: null, type: "" });
    await this.cleanup(previous);
    return null;
  }
}
module.exports = { Wallpaper };
