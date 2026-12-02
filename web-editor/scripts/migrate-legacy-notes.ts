// 旧形式(JSON)のメモを、NOTE_FORMAT.md の形式へ一度だけ一括で変換する。
// 使い方: node web-editor/scripts/migrate-legacy-notes.ts <保存先のフォルダ> [--dry-run]
//   保存先のフォルダは Notes を含むフォルダ(例: ~/Library/Application Support/Narrative)。
// 新しいファイルはタイトルから名前を付けて同じ場所に書き、ファイルの更新日時を旧形式の更新日時にする。
// 元のファイルは消さず、保存先のフォルダの Notes.legacy/ へ同じ構成で移す。
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { linkAddress } from "../src/inline.ts";
import type { Mark, MarkValue, Row, RowKind, Span } from "../src/note.ts";
import { marks } from "../src/note.ts";
import { parseNote, serializeNote } from "../src/note-format.ts";

const { fileBase, freeName } = createRequire(import.meta.url)("../../desktop/notes.cjs");

interface LegacyRun { text: string; decorations?: string[]; ruby?: string; link?: string; linkMode?: "suppressed" | "automatic" }
interface LegacyNode { runs?: LegacyRun[]; children?: LegacyNode[]; kind?: string; code?: boolean; quote?: boolean; number?: number; extraIndent?: number }
interface LegacyNote { id: string; title: string; content: { roots: LegacyNode[] }; modified: number }

const referenceEpoch = Date.UTC(2001, 0, 1);
const legacyExtensions = [".poem", ".narrative"];

function legacyNote(text: string): LegacyNote {
  const { version, note } = JSON.parse(text);
  if (version !== 1 || !note || typeof note.id !== "string" || typeof note.title !== "string" ||
      !Number.isFinite(note.modified) || !Array.isArray(note.content?.roots)) throw new Error("Unsupported legacy file");
  return note;
}

// 旧形式の行の木を、行の列にする(旧 note-file.ts の decodeRows と同じ解釈)。
function legacyRows(note: LegacyNote): Row[] {
  const rows: Row[] = [];
  const remaining: { nodes: Iterator<LegacyNode>; depth: number }[] = [{ nodes: note.content.roots[Symbol.iterator](), depth: 0 }];
  while (remaining.length) {
    const parent = remaining.at(-1)!;
    const next = parent.nodes.next();
    if (next.done) { remaining.pop(); continue; }
    const node = next.value;
    const depth = parent.depth + (node.extraIndent ?? 0);
    const kind: RowKind = node.kind ?? (node.code ? "code" : node.quote ? "quote" : "text");
    if (!["text", "quote", "code"].includes(kind) || !Number.isSafeInteger(depth) || depth < 0) throw new Error("Invalid note line style");
    const spans: Span[] = [];
    const style = node.number === undefined || depth === 0 ? { kind, depth } : { kind, depth, number: node.number };
    const row: Row = { text: "", style, spans };
    const last = new Map<Mark, Span>();
    const add = (mark: Mark, from: number, to: number, value: MarkValue) => {
      const previous = last.get(mark);
      if (previous?.to === from && previous.value === value) previous.to = to;
      else { const span = { mark, from, to, value }; spans.push(span); last.set(mark, span); }
    };
    for (const run of node.runs ?? []) {
      if (typeof run.text !== "string" || /[\r\n]/.test(run.text)) throw new Error("Invalid note run");
      const from = row.text.length;
      row.text += run.text;
      const to = row.text.length;
      if (from === to) continue;
      for (const mark of new Set(run.decorations ?? [])) {
        if ((marks as readonly string[]).includes(mark) && mark !== "link" && mark !== "ruby") add(mark as Mark, from, to, true);
      }
      if (typeof run.ruby === "string" && run.ruby && !/[\r\n]/.test(run.ruby)) add("ruby", from, to, run.ruby);
      const link = typeof run.link === "string" ? linkAddress(run.link) : null;
      if (run.linkMode === "suppressed" || link && run.linkMode !== "automatic") add("link", from, to, run.linkMode === "suppressed" ? false : link!.href);
    }
    rows.push(row);
    remaining.push({ nodes: (node.children ?? [])[Symbol.iterator](), depth: depth + 1 });
  }
  return rows;
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const profile = args.find(arg => !arg.startsWith("--"));
  if (!profile) {
    console.error("使い方: node web-editor/scripts/migrate-legacy-notes.ts <保存先のフォルダ> [--dry-run]");
    process.exit(2);
  }
  const library = path.join(profile, "Notes");
  const backup = path.join(profile, "Notes.legacy");
  const directories = [library];
  for (const entry of await fs.readdir(library, { withFileTypes: true })) {
    if (entry.isDirectory() && !entry.name.startsWith(".")) directories.push(path.join(library, entry.name));
  }
  let converted = 0, failed = 0;
  for (const directory of directories) {
    const files = (await fs.readdir(directory)).filter(name => legacyExtensions.includes(path.extname(name)) && !name.startsWith("."));
    const byId = new Map<string, string[]>();
    for (const name of files) {
      const id = path.basename(name, path.extname(name)).toLowerCase();
      byId.set(id, [...(byId.get(id) ?? []), name]);
    }
    for (const [, names] of byId) {
      // 同じ ID の .poem と .narrative があれば、旧アプリと同じく .poem を使う。
      names.sort((a, b) => (path.extname(a) === ".poem" ? 0 : 1) - (path.extname(b) === ".poem" ? 0 : 1));
      const source = path.join(directory, names[0]!);
      const relative = path.relative(library, directory);
      try {
        const raw = await fs.readFile(source, "utf8");
        if (raw.startsWith("<!-- poem ")) continue;
        const note = legacyNote(raw);
        const text = serializeNote({ header: [["id", note.id.toLowerCase()]], title: note.title, rows: legacyRows(note) });
        parseNote(text);
        const target = await freeName(directory, fileBase(note.title.replace(/[\r\n]+/g, " ")));
        const modified = new Date(referenceEpoch + note.modified * 1000);
        console.log(`${path.join(relative, names.join(" + "))} → ${path.join(relative, path.basename(target))}`);
        converted++;
        if (dryRun) continue;
        await fs.writeFile(target, text, { flag: "wx" });
        await fs.utimes(target, modified, modified);
        await fs.mkdir(path.join(backup, relative), { recursive: true });
        for (const name of names) await fs.rename(path.join(directory, name), path.join(backup, relative, name));
      } catch (error) {
        failed++;
        console.error(`変換できませんでした: ${path.join(relative, names[0]!)}: ${(error as Error).message}`);
      }
    }
  }
  console.log(`${dryRun ? "変換予定" : "変換"}: ${converted}件、失敗: ${failed}件${dryRun ? "(--dry-run のため何も変更していません)" : `。元のファイルは ${backup} にあります。`}`);
  if (failed) process.exitCode = 1;
}

await main();
