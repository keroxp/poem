const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

// メモファイルの形式は web-editor/NOTE_FORMAT.md を参照。
// 本文の読み書きはエディタ(レンダラー)が行い、ここではヘッダー・改行コード・ファイル名を扱う。
const extension = ".poem";
const formatLine = "<!-- poem 1";
const headerEnd = "-->";
const keyPattern = /^[a-z][a-z0-9-]*$/;
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const noteModes = ["outline", "prose"];
const untitled = "無題のメモ";

const missing = error => error.code === "ENOENT";
const exists = error => error.code === "EEXIST";
const formatError = message => Object.assign(new Error(message), { code: "EPOEMFORMAT" });

function checkId(id) {
  if (typeof id !== "string" || !uuidPattern.test(id)) throw new Error("Invalid note ID");
  return id;
}

// グループは Notes 直下のディレクトリ。名前はそのままディレクトリ名になる。
const groupName = name => {
  if (typeof name !== "string" || name !== name.trim() || !name || Buffer.byteLength(name) > 255 ||
      /[\/\\:\0]/.test(name) || name.startsWith(".") || name.endsWith(extension)) throw new Error("Invalid group name");
  return name.normalize("NFC");
};

/** ファイルのヘッダーとタイトルを読む(NOTE_FORMAT.md「ヘッダー」「タイトル」「改行コード」)。 */
function readHead(text) {
  if (typeof text !== "string") throw formatError("Note text must be a string");
  const first = text.indexOf("\n");
  if (first < 0) throw formatError("Missing line break");
  const eol = first > 0 && text[first - 1] === "\r" ? "\r\n" : "\n";
  if (!text.endsWith(eol)) throw formatError("The last line must end with a line break");
  const lines = text.slice(0, -eol.length).split(eol);
  if (lines.some(line => eol === "\n" ? line.includes("\r") : /[\r\n]/.test(line))) throw formatError("Mixed or stray line break");
  if (lines[0] !== formatLine) throw formatError(lines[0].startsWith("<!-- poem ") ? "Unsupported format version" : "Not a Poem note file");
  const header = [];
  let index = 1;
  for (; index < lines.length && lines[index] !== headerEnd; index++) {
    const match = /^([^:]*):(?: (.+))?$/.exec(lines[index]);
    if (!match || !keyPattern.test(match[1]) || header.some(([key]) => key === match[1]) || (match[2] ?? "").includes(headerEnd)) {
      throw formatError("Invalid header field");
    }
    header.push([match[1], match[2] ?? ""]);
  }
  if (index >= lines.length) throw formatError("Unclosed header");
  const title = lines[index + 1];
  if (title === undefined || !(title === "#" || title.startsWith("# "))) throw formatError("Missing title line");
  const id = header.find(([key]) => key === "id")?.[1];
  if (id !== undefined && !uuidPattern.test(id)) throw formatError("Invalid note ID");
  const mode = header.find(([key]) => key === "mode")?.[1] ?? "outline";
  if (!noteModes.includes(mode)) throw formatError("Invalid note mode");
  return { header, id, mode, title: title.slice(2), eol, body: lines.slice(index + 2), lines };
}

// レンダラーが書き出した文字列(改行は LF)に、ID と残すヘッダーと改行コードを付ける。
// ヘッダーのうち、レンダラーが決めるのは mode だけ。ほかは保存済みのファイルのものを残す。
// mode のない文字列(以前の形式のサンプルなど)は mode を書かずに残し、開くときに以前の形式として読ませる。
function compose(text, id, keep = [], eol = "\n") {
  const head = readHead(text);
  if (head.eol !== "\n") throw formatError("Expected LF line breaks from the editor");
  const header = [["id", id], ...(head.header.some(([key]) => key === "mode") ? [["mode", head.mode]] : []),
    ...keep.filter(([key]) => key !== "id" && key !== "mode")];
  const lines = [formatLine, ...header.map(([key, value]) => value ? `${key}: ${value}` : `${key}:`), headerEnd,
    head.title ? `# ${head.title}` : "#", ...head.body];
  return { text: lines.join(eol) + eol, title: head.title };
}

// 新しいメモは文章モードで、空の段落から書き始める。
const newNote = id => compose(`${formatLine}\nmode: prose\n${headerEnd}\n# ${untitled}\n\n`, id);

// ---------------------------------------------------------------- ファイル名(NOTE_FORMAT.md「ファイル名」)

const fullWidth = { "/": "／", "\\": "＼", ":": "：", "*": "＊", "?": "？", "\"": "＂", "<": "＜", ">": "＞", "|": "｜" };
const segmenter = new Intl.Segmenter("ja", { granularity: "grapheme" });
const maxBytes = 200;

function fileBase(title) {
  let name = String(title).normalize("NFC").replace(/[\u0000-\u001f\u007f]/g, "").replace(/[\/\\:*?"<>|]/g, c => fullWidth[c]);
  if (Buffer.byteLength(name) > maxBytes) {
    let cut = "";
    for (const { segment } of segmenter.segment(name)) {
      if (Buffer.byteLength(cut + segment) > maxBytes) break;
      cut += segment;
    }
    name = cut;
  }
  name = name.trim().replace(/^\./, "．").replace(/\.$/, "．");
  if (!name) name = "無題";
  name = name.replace(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?=\.|$)/i, "$1_");
  return name;
}

// 大文字小文字と正規化の違いを無視して比べるための鍵。
const nameKey = name => name.normalize("NFC").toLowerCase();

function stem(file) {
  const name = path.basename(file);
  return name.endsWith(extension) ? name.slice(0, -extension.length) : undefined;
}

// 今の名前が、タイトルから作った名前か、それに番号を付けたものなら true。
function keepsName(file, base) {
  const name = stem(file);
  if (name === undefined) return false;
  if (nameKey(name) === nameKey(base)) return true;
  const match = / ([2-9]|[1-9]\d+)$/.exec(name);
  return Boolean(match) && nameKey(name.slice(0, match.index)) === nameKey(base);
}

async function freeName(directory, base, except) {
  let entries;
  try { entries = await fs.readdir(directory); } catch (error) { if (!missing(error)) throw error; entries = []; }
  const used = new Set(entries.filter(name => !except || nameKey(name) !== nameKey(path.basename(except))).map(nameKey));
  for (let n = 1; ; n++) {
    const name = (n === 1 ? base : `${base} ${n}`) + extension;
    if (!used.has(nameKey(name))) return path.join(directory, name);
  }
}

// 中身を書いて、既存のファイルを上書きせずに置く。名前がふさがっていれば次の番号にする。
async function place(directory, base, text, except) {
  const temporary = path.join(directory, `.${randomUUID()}.tmp`);
  await fs.writeFile(temporary, text, { flag: "wx" });
  try {
    for (;;) {
      const target = await freeName(directory, base, except);
      try {
        await fs.link(temporary, target);
        return target;
      } catch (error) {
        if (!exists(error)) throw error;
      }
    }
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

async function replace(file, text) {
  const temporary = path.join(path.dirname(file), `.${randomUUID()}.tmp`);
  try {
    await fs.writeFile(temporary, text, { flag: "wx" });
    await fs.rename(temporary, file);
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

// 上書きせずに移す。ハードリンクできないボリュームでは、空いていることを確かめてから rename する。
async function moveFile(source, target) {
  try {
    await fs.link(source, target);
  } catch (error) {
    if (!["ENOTSUP", "EPERM", "EXDEV"].includes(error.code)) throw error;
    if (await fs.lstat(target).catch(error => { if (!missing(error)) throw error; })) {
      throw Object.assign(new Error("File already exists"), { code: "EEXIST" });
    }
    await fs.rename(source, target);
    return;
  }
  try { await fs.unlink(source); } catch (error) { await fs.unlink(target); throw error; }
}

async function readNote(file) {
  if (!(await fs.lstat(file)).isFile()) throw new Error("Expected a regular note file");
  return fs.readFile(file, "utf8");
}

class Notes {
  // trashItem は、ファイルをOSのゴミ箱へ移す関数(Electron では shell.trashItem)。
  constructor(profile, trashItem) {
    this.profile = profile;
    this.library = path.join(profile, "Notes");
    this.trashItem = trashItem;
    // 取り消し用に、ゴミ箱へ入れたメモの本文をトークンごとに覚えておく(アプリを終了するまで。取り消しの履歴は画面側で持つ)。
    this.trashed = new Map();
    this.tail = Promise.resolve();
    // ID → ファイルのパス。list() で作り、作成・保存・移動などで更新する。
    this.paths = new Map();
    // ID → 最後に読み書きしたときのファイルの更新時刻とサイズ。外部で書き換えられたかを調べる。
    this.stamps = new Map();
  }

  async stamp(id, file) {
    const { mtimeMs, size } = await fs.stat(file);
    this.stamps.set(id, { mtimeMs, size });
  }

  groupDirectory(group = "") { return group ? path.join(this.library, groupName(group)) : this.library; }

  groupOf(file) { return path.dirname(file) === this.library ? "" : path.basename(path.dirname(file)); }

  has(id) { return typeof id === "string" && this.paths.has(id.toLowerCase()); }

  path(id) {
    const file = typeof id === "string" && this.paths.get(id.toLowerCase());
    if (!file) throw Object.assign(new Error("Note not found"), { code: "ENOENT" });
    return file;
  }

  run(action) {
    const result = this.tail.then(action);
    this.tail = result.catch(() => {});
    return result;
  }

  async item(id, file, text) {
    const { title } = readHead(text);
    return { id, title, modified: (await fs.stat(file)).mtimeMs, group: this.groupOf(file), text };
  }

  // seeds は、保存先が空のときに最初に作るメモの内容。並び順に書くので、最後のメモが最新になる。
  async install(seeds) {
    await fs.mkdir(this.profile, { recursive: true });
    const staging = await fs.mkdtemp(path.join(this.profile, ".notes-"));
    try {
      const now = Date.now() / 1000;
      for (const [index, seed] of seeds.entries()) {
        const { text, title } = compose(seed, randomUUID());
        const file = await place(staging, fileBase(title), text);
        // 書く速さに頼らず、後ろのメモほど新しい更新日時にする。
        await fs.utimes(file, now + index, now + index);
      }
      await fs.rename(staging, this.library);
    } finally {
      await fs.rm(staging, { recursive: true, force: true });
    }
  }

  async list(seeds) {
    let entries;
    try {
      entries = await fs.readdir(this.library, { withFileTypes: true });
    } catch (error) {
      if (!missing(error)) throw error;
      // 保存先がまだない。最初のメモの内容が渡されていなければ、作らずに知らせる。
      if (!seeds) return { notes: [], groups: [], skipped: 0, empty: true };
      await this.install(seeds);
      entries = await fs.readdir(this.library, { withFileTypes: true });
    }

    const notes = [];
    const groups = [];
    const paths = new Map();
    const stamps = new Map();
    let skipped = 0;
    // 名前順に読み、ID が重なったときにどのファイルが ID を持つかを決まった順にする。
    const scan = async (directory, group, entries) => {
      for (const entry of [...entries].sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
        if (!entry.isFile() || entry.name.startsWith(".") || !entry.name.endsWith(extension)) continue;
        const file = path.join(directory, entry.name);
        try {
          const text = await fs.readFile(file, "utf8");
          const head = readHead(text);
          // ID のないファイルや、コピーで ID が重なったファイルには新しい ID を割り当て、次の保存で書く。
          const id = head.id && !paths.has(head.id) ? head.id : randomUUID();
          const stat = await fs.stat(file);
          paths.set(id, file);
          stamps.set(id, { mtimeMs: stat.mtimeMs, size: stat.size });
          notes.push({
            id, title: head.title, modified: stat.mtimeMs, group,
            ...(head.title.trim() ? {} : { text }),
          });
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
    this.paths = paths;
    this.stamps = stamps;
    return { notes, groups, skipped };
  }

  async open(id) {
    const file = this.path(id);
    const text = await readNote(file);
    const item = await this.item(id.toLowerCase(), file, text);
    await this.stamp(id.toLowerCase(), file);
    return item;
  }

  async create(group = "") {
    const directory = this.groupDirectory(group);
    if (group) await fs.mkdir(directory, { recursive: true });
    const id = randomUUID();
    const { text, title } = newNote(id);
    const file = await place(directory, fileBase(title), text);
    this.paths.set(id, file);
    await this.stamp(id, file);
    return this.item(id, file, text);
  }

  async save(id, text) {
    const key = checkId(String(id).toLowerCase());
    const current = this.path(key);
    let keep = [], eol = "\n", gone = false, external = false;
    try {
      const stat = await fs.lstat(current);
      if (!stat.isFile()) throw new Error("Expected a regular note file");
      const stamp = this.stamps.get(key);
      external = Boolean(stamp) && (stamp.mtimeMs !== stat.mtimeMs || stamp.size !== stat.size);
      ({ header: keep, eol } = readHead(await fs.readFile(current, "utf8")));
    } catch (error) {
      if (missing(error)) gone = true;
      else if (error.code !== "EPOEMFORMAT") throw error;
    }
    const composed = compose(text, key, keep, eol);
    const base = fileBase(composed.title);
    let file = current;
    if (gone) {
      // 開いているファイルが外部で消えた・移された。元のグループ(無ければ最上位)に作り直す。
      let directory = path.dirname(current);
      if (!(await fs.stat(directory).catch(error => { if (!missing(error)) throw error; }))?.isDirectory()) directory = this.library;
      await fs.mkdir(directory, { recursive: true });
      file = await place(directory, base, composed.text);
    } else if (external) {
      // 外部で書き換えられている。その内容を残し、別のファイルに保存する。
      file = await place(path.dirname(current), fileBase(`${composed.title} (競合)`), composed.text);
    } else if (keepsName(current, base) || keepsName(current, fileBase(`${composed.title} (競合)`))) {
      await replace(current, composed.text);
    } else {
      file = await place(path.dirname(current), base, composed.text, current);
      this.paths.set(key, file);
      await fs.unlink(current);
    }
    this.paths.set(key, file);
    await this.stamp(key, file);
    const { text: _, ...summary } = await this.item(key, file, composed.text);
    return external && !gone ? { ...summary, conflict: true } : summary;
  }

  async trash(id) {
    const source = this.path(id);
    if (!(await fs.lstat(source)).isFile()) throw new Error("Expected a regular note file");
    const text = await readNote(source);
    const token = randomUUID();
    await this.trashItem(source);
    this.trashed.set(token, text);
    this.paths.delete(id.toLowerCase());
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
    // paths には実際のディレクトリ名が入っている(NFD のこともある)ので、名前ではなく同一性で、移す前に調べる。
    const inside = new Map();
    const moved = [];
    for (const [id, file] of this.paths) {
      const directory = path.dirname(file);
      if (!inside.has(directory)) {
        const stat = await fs.lstat(directory).catch(error => { if (!missing(error)) throw error; });
        inside.set(directory, Boolean(stat && stat.ino === from.ino && stat.dev === from.dev));
      }
      if (inside.get(directory)) moved.push([id, path.basename(file)]);
    }
    await fs.rename(source, target);
    for (const [id, name] of moved) this.paths.set(id, path.join(target, name));
    return path.basename(target);
  }

  // 空のグループだけ消せる(フォルダはOSのゴミ箱へ移す)。中身があるときは何も変えない。
  async deleteGroup(name) {
    const directory = this.groupDirectory(groupName(name));
    // Finder が置く .DS_Store は、中身がないものとして消す。
    await fs.rm(path.join(directory, ".DS_Store"), { force: true });
    if ((await fs.readdir(directory)).length) throw Object.assign(new Error("Group is not empty"), { code: "ENOTEMPTY" });
    await this.trashItem(directory);
  }

  // メモを別のグループ(空文字は最上位)へ移す。同じ名前があれば番号を付け直す。
  async move(id, group = "") {
    const source = this.path(id);
    if (!(await fs.lstat(source)).isFile()) throw new Error("Expected a regular note file");
    const directory = this.groupDirectory(group);
    if (path.dirname(source) === directory) return group;
    if (group && !(await fs.lstat(directory)).isDirectory()) throw new Error("Expected a group directory");
    const name = stem(source);
    for (;;) {
      const target = await freeName(directory, name);
      try {
        await moveFile(source, target);
        this.paths.set(id.toLowerCase(), target);
        return group;
      } catch (error) {
        if (!exists(error)) throw error;
      }
    }
  }

  async restore(id, token, group = "") {
    const key = checkId(String(id).toLowerCase());
    if (this.paths.has(key)) throw Object.assign(new Error("Note already exists"), { code: "EEXIST" });
    const text = this.trashed.get(checkId(String(token).toLowerCase()));
    if (text === undefined) throw new Error("Trash entry not found");
    const { title } = readHead(text);
    // 元のグループが無くなっていれば最上位へ戻す。
    let directory = this.library;
    if (group) {
      const dir = this.groupDirectory(group);
      if ((await fs.lstat(dir).catch(error => { if (!missing(error)) throw error; }))?.isDirectory()) directory = dir;
    }
    const target = await place(directory, fileBase(title), text);
    this.trashed.delete(String(token).toLowerCase());
    this.paths.set(key, target);
    await this.stamp(key, target);
    return this.item(key, target, text);
  }
}

module.exports = { Notes, fileBase, freeName, readHead, compose };
