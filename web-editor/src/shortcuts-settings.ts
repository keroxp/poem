// 設定の「キーボードショートカット」タブ。一覧の描画は ShortcutsPanel スタンザ（初回に Poetic ごと遅延読み込み）、
// キーの録画・衝突の判定・保存はここで持つ。
import type { createBindings } from "./keybindings.ts";
import { assignable, formatKey, recordedKey, reservedKey } from "./keybindings.ts";
import { type ShortcutsViewInput, shortcutsViewState } from "./shortcut-view.ts";

type Bindings = ReturnType<typeof createBindings>;
type Store = { sync(next: ReturnType<typeof shortcutsViewState>): void };

export function installShortcuts(panel: HTMLElement, bindings: Bindings) {
  let recording: string | null = null;
  let held: string[] = [];
  let errors: Record<string, string> = {};
  let ready: Promise<Store> | undefined;
  let store: Store | undefined;

  const load = () => ready ??= (async () => {
    const [{ root }, { ShortcutsPanel }, { shortcutsStore }] = await Promise.all([
      import("./poetic-root.ts"), import("./stanza/ShortcutsPanel.tsx"), import("./store/shortcuts.ts"),
    ]);
    root.mount(ShortcutsPanel, panel, {
      props: {
        start: ({ id }: { id: string }) => start(id),
        act: ({ id }: { id: string }) => act(id),
        resetAll: () => resetAll(),
      },
    });
    return store = shortcutsStore.actions;
  })().catch(error => {
    ready = undefined;
    throw error;
  });

  const input = (): ShortcutsViewInput => ({ recording, held, errors });
  const visible = () => store !== undefined && !panel.hidden;

  function render(focusId?: string) {
    if (!store) return;
    store.sync(shortcutsViewState(bindings, input()));
    // クリックは Poetic の委譲が batch で包むので、この時点の DOM は古い。描き直した後に戻す。
    if (focusId) queueMicrotask(() => panel.querySelector<HTMLElement>(`.shortcut-row[data-command="${CSS.escape(focusId)}"] .shortcut-keys`)?.focus());
  }

  // 失敗の理由は、操作中のキー欄にその場で出す。次の入力か再描画で消える。
  function showError(id: string, message: string) {
    errors = { [id]: message };
    render();
  }

  function onKeyDown(event: KeyboardEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    const id = recording!;
    const key = recordedKey(event);
    if (!key) { showHeld(event); return; }
    if (event.key === "Escape" && !event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey) {
      stopRecording(id);
      return;
    }
    if (!assignable(key)) { showError(id, `${formatKey(key)} は修飾キーが必要です`); return; }
    if (reservedKey(key)) { showError(id, `${formatKey(key)} は固定キーです`); return; }
    const other = bindings.conflict(id, key);
    if (other) { showError(id, `${formatKey(key)} は「${other.label}」で使用中です`); return; }
    bindings.set(id, [key]);
    finishRecording();
    render(id);
  }

  // 録画中は、押されている修飾キーをキー欄に出す。
  function showHeld(event: KeyboardEvent) {
    if (!recording) return;
    // 離したときは、直前のエラーを次の入力まで残す。押したときは消す。
    if (event.type === "keyup" && Object.keys(errors).length) return;
    errors = {};
    held = [event.ctrlKey && "Ctrl", event.altKey && "Alt", event.shiftKey && "Shift", event.metaKey && "Meta"].filter(Boolean) as string[];
    render();
  }

  // 通常のキーを離したときは、キー欄に触れない。
  function onKeyUp(event: KeyboardEvent) {
    if (/^(Shift|Control|Alt|Meta)$/.test(event.key)) showHeld(event);
  }

  function finishRecording() {
    recording = null;
    held = [];
    errors = {};
    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("keyup", onKeyUp, true);
  }

  function stopRecording(focusId?: string) {
    if (!recording) return;
    finishRecording();
    if (visible()) render(focusId);
  }

  function start(id: string) {
    if (recording === id) { stopRecording(); return; }
    if (recording) finishRecording();
    errors = {};
    recording = id;
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    render(id);
  }

  // 変更済みなら初期値に戻す操作、そうでなければ編集の操作になる。
  function act(id: string) {
    if (!bindings.customized(id) || recording === id) { start(id); return; }
    stopRecording();
    const other = bindings.resetConflict(id);
    if (other) { showError(id, `初期値は「${other.label}」で使用中です`); return; }
    bindings.reset(id);
    errors = {};
    render(id);
  }

  function resetAll() {
    stopRecording();
    bindings.resetAll();
    errors = {};
    render();
  }

  return {
    /** キー録画の最中か。ダイアログの Esc で、閉じずに録画だけ取り消すのに使う。 */
    isRecording: () => recording !== null,
    stopRecording: () => stopRecording(),
    /** タブを開いたとき。初回は読み込んでから描く。 */
    async show() {
      await load();
      errors = {};
      render();
    },
  };
}
