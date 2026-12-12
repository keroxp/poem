import assert from "node:assert/strict";
import test from "node:test";
import { commands } from "../src/keybindings.ts";
import { idleInput, shortcutsViewState } from "../src/shortcut-view.ts";

const bindings = (keys: Record<string, string[]> = {}, customized: string[] = []) => ({
  keys: (id: string) => keys[id] ?? [],
  customized: (id: string) => customized.includes(id),
  anyCustomized: () => customized.length > 0,
});
const rowOf = (state: ReturnType<typeof shortcutsViewState>, id: string) =>
  state.groups.flatMap(group => group.rows).find(row => row.id === id)!;
const id = commands[0]!.id;

test("every command appears once, grouped", () => {
  const state = shortcutsViewState(bindings(), idleInput);
  assert.equal(state.groups.flatMap(group => group.rows).length, commands.length);
  assert.equal(state.resetDisabled, true);
});

test("shows 未設定 for a command without keys", () => {
  const row = rowOf(shortcutsViewState(bindings()), id);
  assert.equal(row.empty, true);
  assert.deepEqual(row.chips.map(chip => chip.text), ["未設定"]);
  assert.equal(row.actionLabel, `${row.label}のショートカットを変更`);
});

test("renders each key as caps and separates alternatives with 「または」", () => {
  const row = rowOf(shortcutsViewState(bindings({ [id]: ["Mod-b", "Ctrl-q"] }, [id])), id);
  assert.deepEqual(row.chips.filter(chip => chip.kind === "or").map(chip => chip.text), ["または"]);
  assert.ok(row.chips.filter(chip => chip.kind === "cap").length >= 2);
  assert.equal(new Set(row.chips.map(chip => chip.key)).size, row.chips.length);
  assert.equal(row.customized, true);
  assert.equal(row.actionLabel, `${row.label}のショートカットを初期値に戻す`);
});

test("prompts while recording and shows the held modifiers", () => {
  const prompt = rowOf(shortcutsViewState(bindings(), { recording: id, held: [], errors: {} }), id);
  assert.equal(prompt.recording, true);
  assert.equal(prompt.empty, false);
  assert.deepEqual(prompt.chips.map(chip => chip.text), ["キーを押す…"]);
  const held = rowOf(shortcutsViewState(bindings(), { recording: id, held: ["Shift"], errors: {} }), id);
  assert.deepEqual(held.chips.map(chip => chip.kind), ["cap", "text"]);
  assert.equal(held.chips.at(-1)!.text, "…");
});

test("an error replaces the keys and is announced by the label", () => {
  const row = rowOf(shortcutsViewState(bindings({ [id]: ["Mod-b"] }), { recording: null, held: [], errors: { [id]: "固定キーです" } }), id);
  assert.equal(row.error, true);
  assert.deepEqual(row.chips.map(chip => chip.text), ["固定キーです"]);
  assert.equal(row.keysLabel, "固定キーです");
});

test("while recording a customized row, the action button is the edit action again", () => {
  const state = shortcutsViewState(bindings({ [id]: ["Mod-b"] }, [id]), { recording: id, held: [], errors: {} });
  const row = rowOf(state, id);
  assert.equal(row.resets, false);
  assert.equal(row.actionLabel, `${row.label}のショートカットを変更`);
  assert.equal(rowOf(shortcutsViewState(bindings({ [id]: ["Mod-b"] }, [id])), id).resets, true);
});
