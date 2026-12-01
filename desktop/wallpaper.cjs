const fs = require("node:fs/promises");
const path = require("node:path");

function dataUrl(bytes, type) { return `data:${type || "application/octet-stream"};base64,${bytes.toString("base64")}`; }

class Wallpaper {
  constructor(directory) { this.directory = path.join(directory, "wallpaper"); this.file = path.join(this.directory, "image"); }
  async read() {
    try {
      const bytes = await fs.readFile(this.file);
      let type = "";
      try { type = await fs.readFile(this.file + ".type", "utf8"); }
      catch (error) { if (error.code !== "ENOENT") throw error; }
      return dataUrl(bytes, type);
    }
    catch (error) { if (error.code === "ENOENT") return null; throw error; }
  }
  async save(bytes, type = "") {
    const url = dataUrl(bytes, type);
    await fs.mkdir(this.directory, { recursive: true });
    const temporary = this.file + ".tmp";
    try {
      await fs.writeFile(temporary, bytes, { mode: 0o600 });
      await fs.rename(temporary, this.file);
      await fs.writeFile(this.file + ".type", type, { mode: 0o600 });
    } finally { await fs.rm(temporary, { force: true }); }
    return url;
  }
  async remove() {
    await fs.rm(this.file, { force: true });
    await fs.rm(this.file + ".type", { force: true });
    return null;
  }
}
module.exports = { Wallpaper };
