// 分割したペインのうち、操作の対象になっているエディタ。校正やアウトラインのパネルはこのエディタの内容を表示する。
import type { EditorView } from "@codemirror/view";

let current: EditorView | undefined;
const listeners = new Set<(view: EditorView) => void>();

export const activeEditor = () => current;

/** パネルへ書き出してよいエディタか。まだ決まっていないとき(起動直後)は書き出してよい。 */
export const isActiveEditor = (view: EditorView) => !current || current === view;

export function setActiveEditor(view: EditorView) {
  if (current === view) return;
  current = view;
  for (const listener of listeners) listener(view);
}

export function onActiveEditor(listener: (view: EditorView) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
