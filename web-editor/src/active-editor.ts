import type { EditorView } from "@codemirror/view";

// CodeMirror の拡張からも Workspace の現在のペインを直接参照する。
let readView: (() => EditorView) | undefined;

export function bindActiveEditor(activeView: () => EditorView) {
  readView = activeView;
}

export const activeEditor = () => readView?.();
