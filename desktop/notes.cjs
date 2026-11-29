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
  }

  path(id) { return path.join(this.library, filename(id)); }

  async existingPath(id, directory = this.library) {
    const current = path.join(directory, filename(id));
    try {
      await fs.lstat(current);
      return current;
    } catch (error) {
      if (!missing(error)) throw error;
    }
    return path.join(directory, filename(id, legacyExtension));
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
    const filenames = new Set(entries.map(entry => entry.name));
    let skipped = 0;
    for (const entry of entries) {
      if (!isNoteFile(entry.name)) continue;
      try {
        const item = await read(path.join(this.library, entry.name));
        const extension = path.extname(entry.name);
        if (filename(item.id, extension) !== entry.name) throw new Error("Note filename and ID differ");
        if (extension === legacyExtension && filenames.has(filename(item.id))) continue;
        notes.push(summary(item));
      } catch {
        skipped++;
      }
    }
    notes.sort((a, b) => b.modified - a.modified);
    return { notes, skipped };
  }

  async open(id) {
    const file = await this.existingPath(id);
    const item = await read(file);
    if (filename(item.id) !== filename(id)) throw new Error("Note filename and ID differ");
    return item;
  }

  async create() {
    const item = {
      id: randomUUID(), title: "無題のメモ", content: { roots: [{ runs: [], children: [] }] },
      modified: (Date.now() - referenceEpoch) / 1000,
    };
    await write(this.path(item.id), item, false);
    return item;
  }

  async save(file) {
    const item = validate(file);
    const target = await this.existingPath(item.id);
    if (!(await fs.lstat(target)).isFile()) throw new Error("Expected a regular note file");
    await write(target, item);
    return summary(item);
  }

  async trash(id) {
    const source = await this.existingPath(id);
    if (!(await fs.lstat(source)).isFile()) throw new Error("Expected a regular note file");
    const token = randomUUID();
    await fs.mkdir(this.trashFolder, { recursive: true });
    await fs.rename(source, path.join(this.trashFolder, filename(token, path.extname(source))));
    return token;
  }

  async restore(id, token) {
    const source = await this.existingPath(token, this.trashFolder);
    const item = await read(source);
    if (filename(item.id) !== filename(id)) throw new Error("Trash entry does not match note");
    const target = path.join(this.library, filename(id, path.extname(source)));
    // 同じ ID のメモが別の拡張子で存在する場合も上書きしない。
    const existing = await this.existingPath(id);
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
    return item;
  }
}

module.exports = { Notes };
