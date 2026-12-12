// 同じ文書を複数のエディタ(分割したペイン)で開くための同期。
// 文書ごとに履歴を持つ正本の状態を1つ置き、各エディタの編集を正本と、同じ文書を開いているほかのエディタへ写す。
// エディタの状態は履歴を持たない。取り消し・やり直しは正本の履歴で行い、結果をすべてのエディタへ写す。
import { history, isolateHistory } from "@codemirror/commands";
import type { Extension, StateCommand, TransactionSpec } from "@codemirror/state";
import { Annotation, EditorState, Transaction } from "@codemirror/state";
import type { NoteMode, Row, Typing } from "./note.ts";
import { createNote, modeOf, note, noteHistory, noteMode, setMode, setNote } from "./note.ts";

// 同期で写した取引の印。写した先からさらに写さない。
export const synced = Annotation.define<boolean>();

const noteChanged = (tr: Transaction) => {
  const before = tr.startState.field(note), after = tr.state.field(note);
  return before.rows !== after.rows || before.inline !== after.inline;
};

/** 写す必要のある取引か(本文か、行の種類・文字装飾が変わったもの)。 */
export const needsSync = (tr: Transaction) => !tr.annotation(synced) && (tr.docChanged || noteChanged(tr));

function annotationsOf(tr: Transaction, withHistory: boolean) {
  const annotations: Annotation<unknown>[] = [synced.of(true)];
  const userEvent = tr.annotation(Transaction.userEvent);
  if (userEvent) annotations.push(Transaction.userEvent.of(userEvent));
  if (withHistory) {
    const isolate = tr.annotation(isolateHistory);
    if (isolate) annotations.push(isolateHistory.of(isolate));
    if (tr.annotation(Transaction.addToHistory) === false) annotations.push(Transaction.addToHistory.of(false));
  }
  return annotations;
}

const snapshotOf = (state: EditorState, typing?: Typing) => {
  const { rows, inline } = state.field(note);
  return setNote.of({ rows, inline, typing });
};

/** 正本の状態を作る。 */
export function createModel(rows: Row[], mode: NoteMode = "outline") {
  const { doc, extension } = createNote(rows);
  return EditorState.create({ doc, extensions: [noteMode.init(() => mode), ...modelExtensions(extension)] });
}

const modelExtensions = (noteExtension: Extension) => [
  noteExtension, noteHistory, history(), EditorState.allowMultipleSelections.of(true),
];

/** 正本の内容(本文・行の種類・文字装飾)から、エディタ用の状態を作る。 */
export function editorState(model: EditorState, extensions: Extension[], selection?: EditorState["selection"]) {
  const { rows, inline } = model.field(note);
  return EditorState.create({
    doc: model.doc,
    selection,
    extensions: [note.init(() => ({ rows, inline })), noteMode.init(() => modeOf(model)), ...extensions],
  });
}

/**
 * エディタの取引を正本に記録した結果。行の種類と文字装飾は、編集したエディタの結果をそのまま使う。
 * カーソル移動だけの取引は正本へ写さないので、編集の直前に正本の選択範囲を編集前の位置へ合わせる。
 * 履歴は「編集前の選択範囲」を取り消し時に戻す位置として覚え、また選択の移動で取り消しの単位を区切る。
 */
export function record(model: EditorState, tr: Transaction) {
  if (!model.selection.eq(tr.startState.selection)) {
    model = model.update({
      selection: tr.startState.selection,
      annotations: [synced.of(true), Transaction.userEvent.of("select")],
    }).state;
  }
  return model.update({
    changes: tr.changes,
    selection: tr.state.selection,
    effects: snapshotOf(tr.state),
    annotations: annotationsOf(tr, true),
  }).state;
}

/**
 * 文書の種類を切り替えた正本の取引。履歴には入れず、写した取引として扱う(再び写さない)。
 * 本文・行・装飾は変えないので、mirrorSpec で各エディタへ種類だけを写す。
 */
export const modeTransaction = (model: EditorState, mode: NoteMode) =>
  model.update({ effects: setMode.of(mode), annotations: [synced.of(true), Transaction.addToHistory.of(false)] });

/**
 * ほかのエディタへ写す取引。本文の変更と、行の種類・文字装飾のスナップショットを写す。
 * 入力中の文字装飾(typing)はエディタごとに違うので、装飾は推測させずに結果を渡す。
 * ただし、どちらにも入力中の指定がなければ推測の結果は同じになるので、本文の変更だけを写して
 * 校正やアウトラインの数え直しを差分で済ませる。
 */
export function mirrorSpec(tr: Transaction, target: EditorState): TransactionSpec {
  const modes = tr.effects.filter(effect => effect.is(setMode));
  // 文書の種類だけが変わった取引は、本文も行も変えないので種類だけを写す。
  if (modes.length && !tr.docChanged && !tr.effects.some(effect => effect.is(setNote))) {
    return { effects: modes, annotations: [synced.of(true), Transaction.addToHistory.of(false)] };
  }
  // 写す先で押してある文字装飾(入力中の指定)は、スナップショットで消さずに残す。
  const { typing } = target.field(note);
  const effects = tr.effects.filter(effect => effect.is(setNote)).map(effect => setNote.of({ ...effect.value, typing }));
  const exact = effects.length > 0 ||
    (tr.docChanged && tr.startState.field(note).typing === undefined && typing === undefined);
  return {
    changes: tr.changes,
    effects: exact ? effects : snapshotOf(tr.state, typing),
    annotations: annotationsOf(tr, false),
  };
}

/** 正本で取り消し・やり直しを実行し、成功したらその取引を返す。 */
export function runOnModel(model: EditorState, command: StateCommand) {
  let result: Transaction | undefined;
  command({ state: model, dispatch: tr => { result = tr; } });
  return result;
}
