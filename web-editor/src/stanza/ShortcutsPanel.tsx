import { css, defineCommand, defineEach, defineRef, defineStore, html, type Props, type StanzaDefinition } from "poetic";
import type { createBindings } from "@/keybindings.ts";
import { assignable, formatKey, recordedKey, reservedKey } from "@/keybindings.ts";
import { shortcutCommands } from "@/settings-commands.ts";
import { icon } from "./icon.ts";
import { keySymbols, shortcutsViewState, type Chip, type ShortcutRowState, type ShortcutsViewInput } from "@/shortcut-view.ts";
import { settingsStore } from "@/store/settings.ts";
import { shortcutsStore } from "@/store/shortcuts.ts";

const symbolIcons = [...new Set(Object.values(keySymbols).map(symbol => symbol.icon))];

/** コマンド1行。キー欄を押すと録画を始め、右のボタンは編集か初期値への復帰になる。 */
const ShortcutRow = (props: Props<{
  id: string;
  label: string;
  customized: boolean;
  recording: boolean;
  empty: boolean;
  error: boolean;
  chips: Chip[];
  keysLabel: string;
  keysTitle: string;
  resets: boolean;
  actionLabel: string;
}>): StanzaDefinition => {
  const panel = defineStore(shortcutsStore);
  const start = defineCommand(shortcutCommands.start);
  const act = defineCommand(shortcutCommands.act);
  const keys = defineRef("button");
  const chips = defineEach(props, p => p.chips, chip => chip.key);
  return {
    view: html(
      <div class="shortcut-row" data-command={props.bind.id} data-customized={props.bind.customized}>
        <span>{props.bind.label}</span>
        <button ref={keys} type="button" class="shortcut-keys" title={props.bind.keysTitle} aria-label={props.bind.keysLabel}
          data-recording={props.bind.recording} data-empty={props.bind.empty} data-error={props.bind.error}
          onClick={start.send.with({ id: props.bind.id })}>
          <span class="shortcut-combo">
            {chips.map(chip => (
              <kbd class="shortcut-chip" data-kind={chip.bind.kind} aria-label={chip.bind.name}>
                {symbolIcons.map(name => icon(name, { present: chip.bind.icon.is(name) }))}
                <span>{chip.bind.text}</span>
              </kbd>
            ))}
          </span>
        </button>
        <button type="button" class="list-row-action" data-recording={props.bind.recording}
          title={props.bind.actionLabel} aria-label={props.bind.actionLabel}
          onClick={act.send.with({ id: props.bind.id })}>
          {icon("reset", { present: props.bind.resets })}
          {icon("edit", { present: props.bind.resets.not() })}
        </button>
      </div>,
    ),
    // 子スタンザの要素は親から触れないので、ストア経由の指示で操作した行のキー欄へフォーカスを戻す。
    // store.sync の直後に DOM は最新になるので、描画待ちはしない。
    connect: ({ use, signal }) => {
      let seen = use(panel).get().focus.n;
      use(panel).subscribe(() => {
        const { id, n } = use(panel).get().focus;
        if (n === seen) return;
        seen = n;
        if (id === use(props).id) use(keys).focus();
      }, { signal });
    },
  };
};

const ShortcutGroup = (props: Props<{
  name: string;
  rows: ShortcutRowState[];
}>): StanzaDefinition => {
  const rows = defineEach(props, p => p.rows, row => row.id);
  return {
    view: html(
      <fieldset class="shortcut-group">
        <legend>{props.bind.name}</legend>
        <div class="shortcut-rows">
        {rows.map(row => <ShortcutRow id={row.bind.id} label={row.bind.label} customized={row.bind.customized} recording={row.bind.recording}
          empty={row.bind.empty} error={row.bind.error} chips={row.bind.chips} keysLabel={row.bind.keysLabel}
          keysTitle={row.bind.keysTitle} resets={row.bind.resets} actionLabel={row.bind.actionLabel} />)}
        </div>
      </fieldset>,
    ),
  };
};

type Bindings = ReturnType<typeof createBindings>;

/** 設定の「キーボードショートカット」タブ。キーの録画・衝突の判定・保存もここで行う。 */
export const ShortcutsPanel = (props: Props<{ bindings: Bindings }>): StanzaDefinition => {
  const panel = defineStore(shortcutsStore);
  const settings = defineStore(settingsStore);
  const resetAll = defineCommand(shortcutCommands.resetAll);
  const start = defineCommand(shortcutCommands.start);
  const act = defineCommand(shortcutCommands.act);
  const groups = defineEach(panel, state => state.groups, group => group.name);
  return {
    view: html(
      <div class="shortcut-panel">
        <p class="shortcut-help">キーをクリックして、割り当てたいキーの組み合わせを押します。Esc で取り消します。</p>
        <div class="shortcut-groups">
          {groups.map(group => <ShortcutGroup name={group.bind.name} rows={group.bind.rows} />)}
        </div>
        <button type="button" class="shortcut-reset" disabled={panel.bind.resetDisabled} onClick={resetAll.send}>すべて初期値に戻す</button>
      </div>,
    ),
    // 親の .settings-shortcuts（グリッド）の直接の子として並べる。
    style: css`:scope { display: contents; }`,
    connect: ({ use, signal }) => {
      const bindings = use(props).bindings;
      const store = use(panel).actions;
      let recording: string | null = null;
      let held: string[] = [];
      let errors: Record<string, string> = {};
      const input = (): ShortcutsViewInput => ({ recording, held, errors });
      const visible = () => use(settings).get().tab === "shortcuts";

      function render(focusId?: string) {
        store.sync(shortcutsViewState(bindings, input()));
        if (focusId) store.focus(focusId);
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

      function startRecording(id: string) {
        if (recording === id) { stopRecording(); return; }
        if (recording) finishRecording();
        errors = {};
        recording = id;
        window.addEventListener("keydown", onKeyDown, true);
        window.addEventListener("keyup", onKeyUp, true);
        render(id);
      }

      use(start).handle(({ id }) => startRecording(id), { signal });
      // 変更済みなら初期値に戻す操作、そうでなければ編集の操作になる。
      use(act).handle(({ id }) => {
        if (!bindings.customized(id) || recording === id) { startRecording(id); return; }
        stopRecording();
        const other = bindings.resetConflict(id);
        if (other) { showError(id, `初期値は「${other.label}」で使用中です`); return; }
        bindings.reset(id);
        errors = {};
        render(id);
      }, { signal });
      use(resetAll).handle(() => {
        stopRecording();
        bindings.resetAll();
        errors = {};
        render();
      }, { signal });

      // 録画中の Esc は、ダイアログを閉じずに録画だけ取り消す。ダイアログが閉じるときも録画を止める。
      document.addEventListener("cancel", event => {
        if (recording) { event.preventDefault(); stopRecording(); }
      }, { capture: true, signal });
      document.addEventListener("close", () => stopRecording(), { capture: true, signal });
      // タブを離れたら録画を止め、開いたときは失敗の表示を消して描き直す。
      let shown = visible();
      let session = use(settings).get().session;
      use(settings).subscribe(() => {
        const now = visible();
        const opened = use(settings).get().session !== session;
        session = use(settings).get().session;
        // タブを離れるときも、録画の表示を戻すために描き直す。
        if (recording && (!now || opened)) { finishRecording(); render(); }
        if (now && (!shown || opened)) { errors = {}; render(); }
        shown = now;
      }, { signal });
      signal.addEventListener("abort", () => finishRecording(), { once: true });
      render();
    },
  };
};
