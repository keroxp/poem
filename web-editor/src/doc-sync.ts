// 同じ文書を複数のエディタ(分割したペイン)で開くための同期。
// 文書ごとに履歴を持つ正本の状態を1つ置き、各エディタの編集を正本と、同じ文書を開いているほかのエディタへ写す。
// エディタの状態は履歴を持たない。取り消し・やり直しは正本の履歴で行い、結果をすべてのエディタへ写す。
import { history, isolateHistory } from "@codemirror/commands";
import type { Extension, StateCommand, TransactionSpec } from "@codemirror/state";
import { Annotation, EditorState, Transaction } from "@codemirror/state";
import type { Row } from "./note.ts";
import { createNote, note, noteHistory, setNote } from "./note.ts";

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

const snapshotOf = (state: EditorState) => {
  const { rows, inline } = state.field(note);
  return setNote.of({ rows, inline });
};

/** 正本の状態を作る。 */
export function createModel(rows: Row[]) {
  const { doc, extension } = createNote(rows);
  return EditorState.create({ doc, extensions: modelExtensions(extension) });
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
    extensions: [note.init(() => ({ rows, inline })), ...extensions],
  });
}

/** エディタの取引を正本に記録する。行の種類と文字装飾は、編集したエディタの結果をそのまま使う。 */
export function recordSpec(tr: Transaction): TransactionSpec {
  return {
    changes: tr.changes,
    selection: tr.state.selection,
    effects: snapshotOf(tr.state),
    annotations: annotationsOf(tr, true),
  };
}

/**
 * ほかのエディタへ写す取引。本文の変更と、行の種類・文字装飾のスナップショットを写す。
 * 入力中の文字装飾(typing)はエディタごとに違うので、装飾は推測させずに結果を渡す。
 * ただし、どちらにも入力中の指定がなければ推測の結果は同じになるので、本文の変更だけを写して
 * 校正やアウトラインの数え直しを差分で済ませる。
 */
export function mirrorSpec(tr: Transaction, target: EditorState): TransactionSpec {
  const effects = tr.effects.filter(effect => effect.is(setNote));
  const exact = effects.length > 0 ||
    (tr.docChanged && tr.startState.field(note).typing === undefined && target.field(note).typing === undefined);
  return {
    changes: tr.changes,
    effects: exact ? effects : snapshotOf(tr.state),
    annotations: annotationsOf(tr, false),
  };
}

/** 正本で取り消し・やり直しを実行し、成功したらその取引を返す。 */
export function runOnModel(model: EditorState, command: StateCommand) {
  let result: Transaction | undefined;
  command({ state: model, dispatch: tr => { result = tr; } });
  return result;
}
