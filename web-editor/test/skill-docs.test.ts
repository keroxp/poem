import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { commands, reservedKeys } from "../src/keybindings.ts";
import { builtinThemeIds, typography } from "../src/theme.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const readSkillDoc = (...parts: string[]) => readFileSync(path.join(root, "skills", "poem", ...parts), "utf8");

test("skills/poem/references/keybindings.md に全コマンドIDと予約キーが記載されている", () => {
  const doc = readSkillDoc("references", "keybindings.md");
  for (const command of commands) {
    assert.ok(doc.includes(`\`${command.id}\``), `keybindings.md にコマンド ID "${command.id}" がありません`);
  }
  for (const key of reservedKeys) {
    assert.ok(doc.includes(`\`${key}\``), `keybindings.md に予約キー "${key}" がありません`);
  }
});

test("skills/poem/references/settings.md に全組み込みテーマIDと文字組みキーが記載されている", () => {
  const doc = readSkillDoc("references", "settings.md");
  for (const id of builtinThemeIds) {
    assert.ok(doc.includes(`\`${id}\``), `settings.md に組み込みテーマ ID "${id}" がありません`);
  }
  for (const key of Object.keys(typography)) {
    assert.ok(doc.includes(`\`${key}\``), `settings.md に文字組みキー "${key}" がありません`);
  }
});
