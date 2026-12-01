const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const referenceEpoch = Date.UTC(2001, 0, 1);
const noteExtension = ".poem";
const legacyExtension = ".narrative";
const isNoteFile = name => [noteExtension, legacyExtension].includes(path.extname(name));
const filename = (id, extension = noteExtension) => {
  if (typeof id !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
    throw new Error("Invalid note ID");
  }
  return id.toLowerCase() + extension;
};
// タイトルが空のメモを一覧に出すための、本文の最初の空でない行。
function preview(roots) {
  const stack = [...roots].reverse();
  while (stack.length) {
    const node = stack.pop();
    const text = (node.runs ?? []).map(run => run.text).join("").trim();
    if (text) return text.slice(0, 60);
    stack.push(...[...(node.children ?? [])].reverse());
  }
  return "";
}
const summary = ({ id, title, modified, content }) => ({
  id: id.toLowerCase(), title, modified, preview: title.trim() ? "" : preview(content?.roots ?? []),
});
const missing = error => error.code === "ENOENT";
// グループは Notes 直下のディレクトリ。名前はそのままディレクトリ名になる。
const groupName = name => {
  if (typeof name !== "string" || name !== name.trim() || !name || Buffer.byteLength(name) > 255 ||
      /[\/\\:\0]/.test(name) || name.startsWith(".") || isNoteFile(name)) throw new Error("Invalid group name");
  return name.normalize("NFC");
};

function validate({ version, note }) {
  if (version !== 1 || !note || typeof note.title !== "string" || !Number.isFinite(note.modified) ||
      !Array.isArray(note.content?.roots)) throw new Error("Unsupported Poem file");
  filename(note.id);
  return note;
}

async function read(file) {
  if (!(await fs.lstat(file)).isFile()) throw new Error("Expected a regular note file");
  return validate(JSON.parse(await fs.readFile(file, "utf8")));
}

async function write(file, note, replace = true) {
  const temporary = path.join(path.dirname(file), `.${randomUUID()}.tmp`);
  try {
    await fs.writeFile(temporary, JSON.stringify({ version: 1, note }) + "\n", { flag: "wx" });
    if (replace) await fs.rename(temporary, file);
    else await fs.link(temporary, file);
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

class Notes {
  constructor(profile, trialProfile) {
    this.profile = profile;
    this.trialLibrary = trialProfile && path.join(trialProfile, "Notes");
    this.library = path.join(profile, "Notes");
    this.trashFolder = path.join(profile, "Trash");
    this.tail = Promise.resolve();
    // ID → 所属グループ。list() で作り、移動や作成で更新する。
    this.groupOf = new Map();
  }

  groupDirectory(group = "") { return group ? path.join(this.library, groupName(group)) : this.library; }

  path(id, group = this.groupOf.get(String(id).toLowerCase()) ?? "") {
    return path.join(this.groupDirectory(group), filename(id));
  }

  async existingPath(id, directory) {
    const directories = directory ? [directory] : [this.groupDirectory(this.groupOf.get(String(id).toLowerCase()) ?? ""), this.library];
    for (const dir of new Set(directories)) {
      const current = path.join(dir, filename(id));
      try {
        await fs.lstat(current);
        return current;
      } catch (error) {
        if (!missing(error)) throw error;
      }
      const legacy = path.join(dir, filename(id, legacyExtension));
      try {
        await fs.lstat(legacy);
        return legacy;
      } catch (error) {
        if (!missing(error)) throw error;
      }
    }
    return path.join(directories[0], filename(id, legacyExtension));
  }

  run(action) {
    const result = this.tail.then(action);
    this.tail = result.catch(() => {});
    return result;
  }

  async install(seed) {
    await fs.mkdir(this.profile, { recursive: true });
    const staging = await fs.mkdtemp(path.join(this.profile, ".notes-"));
    try {
      let previous;
      try {
        previous = JSON.parse(await fs.readFile(path.join(this.profile, "notes.json"), "utf8"));
        if (!Array.isArray(previous)) throw new Error("Invalid legacy note library");
      } catch (error) {
        if (!missing(error)) throw error;
      }

      if (previous) {
        for (const item of previous) {
          const note = validate({ version: 1, note: item });
          await write(path.join(staging, filename(note.id)), note, false);
        }
      } else {
        let trialEntries;
        if (this.trialLibrary) {
          try { trialEntries = await fs.readdir(this.trialLibrary, { withFileTypes: true }); }
          catch (error) { if (!missing(error)) throw error; }
        }
        if (trialEntries) {
          for (const entry of trialEntries) {
            if (entry.isFile() && isNoteFile(entry.name)) {
              await fs.copyFile(path.join(this.trialLibrary, entry.name), path.join(staging, entry.name));
            }
          }
        } else {
          const note = validate(seed);
          await write(path.join(staging, filename(note.id)), note, false);
        }
      }
      await fs.rename(staging, this.library);
    } finally {
      await fs.rm(staging, { recursive: true, force: true });
    }
  }

  async list(seed) {
    let entries;
    try {
      entries = await fs.readdir(this.library, { withFileTypes: true });
    } catch (error) {
      if (!missing(error)) throw error;
      await this.install(seed);
      entries = await fs.readdir(this.library, { withFileTypes: true });
    }

    const notes = [];
    const groups = [];
    let skipped = 0;
    const scan = async (directory, group, entries) => {
      const filenames = new Set(entries.map(entry => entry.name));
      for (const entry of entries) {
        if (!isNoteFile(entry.name)) continue;
        try {
          const item = await read(path.join(directory, entry.name));
          const extension = path.extname(entry.name);
          if (filename(item.id, extension) !== entry.name) throw new Error("Note filename and ID differ");
          if (extension === legacyExtension && filenames.has(filename(item.id))) continue;
          notes.push({ ...summary(item), group });
        } catch {
          skipped++;
        }
      }
    };
    await scan(this.library, "", entries);
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
      try { groupName(entry.name); } catch { continue; }
      groups.push(entry.name);
      let inner;
      try { inner = await fs.readdir(path.join(this.library, entry.name), { withFileTypes: true }); }
      catch { skipped++; continue; }
      await scan(path.join(this.library, entry.name), entry.name, inner);
    }
    notes.sort((a, b) => b.modified - a.modified);
    groups.sort((a, b) => a.localeCompare(b, "ja"));
    this.groupOf = new Map(notes.map(item => [item.id, item.group]));
    return { notes, groups, skipped };
  }

  async open(id) {
    const file = await this.existingPath(id);
    const item = await read(file);
    if (filename(item.id) !== filename(id)) throw new Error("Note filename and ID differ");
    return item;
  }

  async create(group = "") {
    const directory = this.groupDirectory(group);
    if (group) await fs.mkdir(directory, { recursive: true });
    const item = {
      id: randomUUID(), title: "無題のメモ", content: { roots: [{ runs: [], children: [] }] },
      modified: (Date.now() - referenceEpoch) / 1000,
    };
    await write(path.join(directory, filename(item.id)), item, false);
    this.groupOf.set(item.id, group);
    return { ...item, group };
  }

  async save(file) {
    const item = validate(file);
    const target = await this.existingPath(item.id);
    if (!(await fs.lstat(target)).isFile()) throw new Error("Expected a regular note file");
    await write(target, item);
    return { ...summary(item), group: path.dirname(target) === this.library ? "" : path.basename(path.dirname(target)) };
  }

  async trash(id) {
    const source = await this.existingPath(id);
    if (!(await fs.lstat(source)).isFile()) throw new Error("Expected a regular note file");
    const token = randomUUID();
    await fs.mkdir(this.trashFolder, { recursive: true });
    await fs.rename(source, path.join(this.trashFolder, filename(token, path.extname(source))));
    this.groupOf.delete(String(id).toLowerCase());
    return token;
  }

  async createGroup(name) {
    const normalized = groupName(name);
    await fs.mkdir(this.groupDirectory(normalized));
    return normalized;
  }

  async renameGroup(name, next) {
    const source = this.groupDirectory(name), target = this.groupDirectory(next);
    if (!name || !next) throw new Error("Invalid group name");
    if (!(await fs.lstat(source)).isDirectory()) throw new Error("Expected a group directory");
    // 大文字小文字だけの違いは同じ場所を指すので許す。それ以外で既にあれば上書きしない。
    const [from, to] = [await fs.lstat(source), await fs.lstat(target).catch(error => { if (!missing(error)) throw error; })];
    if (to && !(to.ino === from.ino && to.dev === from.dev)) {
      throw Object.assign(new Error("Group already exists"), { code: "EEXIST" });
    }
    await fs.rename(source, target);
    const renamed = path.basename(target);
    for (const [id, group] of this.groupOf) if (group === name) this.groupOf.set(id, renamed);
    return renamed;
  }

  // 空のグループだけ消せる。中身があるときは何も変えない。
  async deleteGroup(name) {
    const directory = this.groupDirectory(groupName(name));
    // Finder が置く .DS_Store は、中身がないものとして消す。
    await fs.rm(path.join(directory, ".DS_Store"), { force: true });
    await fs.rmdir(directory);
    for (const [id, group] of this.groupOf) if (group === name) this.groupOf.delete(id);
  }

  // メモを別のグループ(空文字は最上位)へ移す。
  async move(id, group = "") {
    const source = await this.existingPath(id);
    if (!(await fs.lstat(source)).isFile()) throw new Error("Expected a regular note file");
    const directory = this.groupDirectory(group);
    if (path.dirname(source) === directory) return group;
    if (group && !(await fs.lstat(directory)).isDirectory()) throw new Error("Expected a group directory");
    const target = path.join(directory, path.basename(source));
    // 別の拡張子の同じ ID が移動先にあっても上書きしない。
    const existing = await this.existingPath(id, directory);
    if (await fs.lstat(existing).catch(error => { if (!missing(error)) throw error; })) {
      throw Object.assign(new Error("Note already exists"), { code: "EEXIST" });
    }
    try {
      await fs.link(source, target);
      try { await fs.unlink(source); } catch (error) { await fs.unlink(target); throw error; }
    } catch (error) {
      // ハードリンクできないボリュームでは、移動先が空であることを確かめてから rename する。
      if (!["ENOTSUP", "EPERM", "EXDEV"].includes(error.code)) throw error;
      await fs.rename(source, target);
    }
    this.groupOf.set(String(id).toLowerCase(), group);
    return group;
  }

  async restore(id, token, group = "") {
    const source = await this.existingPath(token, this.trashFolder);
    const item = await read(source);
    if (filename(item.id) !== filename(id)) throw new Error("Trash entry does not match note");
    // 元のグループが無くなっていれば最上位へ戻す。
    let directory = this.library;
    if (group) {
      const dir = this.groupDirectory(group);
      if ((await fs.lstat(dir).catch(error => { if (!missing(error)) throw error; }))?.isDirectory()) directory = dir;
      else group = "";
    }
    const target = path.join(directory, filename(id, path.extname(source)));
    // 同じ ID のメモが別の拡張子で存在する場合も上書きしない。
    const existing = await this.existingPath(id, directory);
    if (existing !== target) {
      const present = await fs.lstat(existing).catch(error => {
        if (!missing(error)) throw error;
      });
      if (present) throw Object.assign(new Error("Note already exists"), { code: "EEXIST" });
    }
    await fs.link(source, target);
    try {
      await fs.unlink(source);
    } catch (error) {
      await fs.unlink(target);
      throw error;
    }
    this.groupOf.set(item.id.toLowerCase(), group);
    return { ...item, group };
  }
}

module.exports = { Notes };
