import { defineCommand, defineEach, defineRef, defineState, defineStore, html, type Props, type StanzaDefinition } from "poetic";
import type { createBindings } from "@/keybindings.ts";
import { assignable, formatKey, recordedKey, reservedKey } from "@/keybindings.ts";
import { shortcutCommands } from "@/settings-commands.ts";
import { iconAttributes } from "@/icons.ts";
import { icon, iconShapes } from "./icon.ts";
import { idleInput, keySymbols, shortcutsViewState, type ShortcutGroupState, type ShortcutRowState, type ShortcutsViewInput } from "@/shortcut-view.ts";
import { settingsStore } from "@/store/settings.ts";
import { shortcutsStore } from "@/store/shortcuts.ts";

const symbolIcons = [...new Set(Object.values(keySymbols).map(symbol => symbol.icon))];

/** コマンド1行。キー欄を押すと録画を始め、右のボタンは編集か初期値への復帰になる。 */
const ShortcutRow = (props: Props<{ row: ShortcutRowState }>): StanzaDefinition => {
  const row = props.bind.row.bind;
  const panel = defineStore(shortcutsStore);
  const start = defineCommand(shortcutCommands.start);
  const act = defineCommand(shortcutCommands.act);
  const keys = defineRef("button");
  const chips = defineEach(props, p => p.row.chips, chip => chip.key);
  return {
    view: html(
      <div class="shortcut-row" data-command={row.id} data-customized={row.customized}>
        <span>{row.label}</span>
        <button ref={keys} type="button" class="shortcut-keys" title={row.keysTitle} aria-label={row.keysLabel}
          data-recording={row.recording} data-empty={row.empty} data-error={row.error}
          onClick={start.send.with({ id: row.id })}>
          <span class="shortcut-combo">
            {chips.map(chip => (
              <kbd class="shortcut-chip" data-kind={chip.bind.kind} aria-label={chip.bind.name}>
                <svg {...iconAttributes} present={chip.bind.href.is(null).not()}><use href={chip.bind.href} /></svg>
                <span>{chip.bind.text}</span>
              </kbd>
            ))}
          </span>
        </button>
        <button type="button" class="list-row-action" data-recording={row.recording}
          title={row.actionLabel} aria-label={row.actionLabel}
          onClick={act.send.with({ id: row.id })}>
          {icon("reset", { present: row.resets })}
          {icon("edit", { present: row.resets.not() })}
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
        if (id === use(props).row.id) use(keys).focus();
      }, { signal });
    },
  };
};

const ShortcutGroup = (props: Props<{ group: ShortcutGroupState }>): StanzaDefinition => {
  const rows = defineEach(props, p => p.group.rows, row => row.id);
  return {
    view: html(
      <fieldset class="shortcut-group">
        <legend>{props.bind.group.bind.name}</legend>
        <div class="shortcut-rows">
          {rows.map(row => <ShortcutRow row={row.value} />)}
        </div>
      </fieldset>,
    ),
  };
};

type Bindings = ReturnType<typeof createBindings>;

/** 設定の「キーボードショートカット」タブ。キーの録画・衝突の判定・保存もここで行う。 */
export const ShortcutsPanel = (props: Props<{ hidden: boolean; bindings: Bindings }>): StanzaDefinition => {
  const panel = defineStore(shortcutsStore);
  const settings = defineStore(settingsStore);
  const resetAll = defineCommand(shortcutCommands.resetAll);
  const start = defineCommand(shortcutCommands.start);
  const act = defineCommand(shortcutCommands.act);
  const [input, actions] = defineState(idleInput, {
    start: (_, id: string) => ({ ...idleInput, recording: id }),
    stop: () => ({ ...idleInput }),
    error: (state, errors: ShortcutsViewInput["errors"]) => ({ ...state, errors }),
    hold: (state, held: string[]) => ({ ...state, held, errors: {} }),
  });
  const groups = defineEach(panel, state => state.groups, group => group.name);
  return {
    view: html(
      <div class="settings-shortcuts" role="tabpanel" id="settings-panel-shortcuts" aria-labelledby="settings-tab-shortcuts"
        data-settings-panel="shortcuts" hidden={props.bind.hidden}>
        <svg width="0" height="0" aria-hidden="true" class="shortcut-symbols">
          <defs>{symbolIcons.map(name => <g id={"shortcut-" + name}>{iconShapes(name)}</g>)}</defs>
        </svg>
        <p class="shortcut-help">キーをクリックして、割り当てたいキーの組み合わせを押します。Esc で取り消します。</p>
        <div class="shortcut-groups">
          {groups.map(group => <ShortcutGroup group={group.value} />)}
        </div>
        <button type="button" class="shortcut-reset" disabled={panel.bind.resetDisabled} onClick={resetAll.send}>すべて初期値に戻す</button>
      </div>,
    ),
    connect: ({ use, signal }) => {
      const bindings = use(props).bindings;
      const store = use(panel).actions;
      const edit = use(actions);
      const recording = () => use(input).get().recording;
      const visible = () => use(settings).get().tab === "shortcuts";

      // defineDerived は入力元が1つなので、外部の割り当てと局所状態をここで合わせる。
      const render = () => store.sync(shortcutsViewState(bindings, use(input).get()));
      use(input).subscribe(render, { signal });

      // 失敗の理由は、操作中のキー欄にその場で出す。次の入力か再描画で消える。
      function showError(id: string, message: string) {
        edit.error({ [id]: message });
      }

      function onKeyDown(event: KeyboardEvent) {
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat) return;
        const id = recording()!;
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
        stopRecording(id);
      }

      // 録画中は、押されている修飾キーをキー欄に出す。
      function showHeld(event: KeyboardEvent) {
        if (!recording()) return;
        // 離したときは、直前のエラーを次の入力まで残す。押したときは消す。
        if (event.type === "keyup" && Object.keys(use(input).get().errors).length) return;
        edit.hold([event.ctrlKey && "Ctrl", event.altKey && "Alt", event.shiftKey && "Shift", event.metaKey && "Meta"].filter(Boolean) as string[]);
      }

      // 通常のキーを離したときは、キー欄に触れない。
      function onKeyUp(event: KeyboardEvent) {
        if (/^(Shift|Control|Alt|Meta)$/.test(event.key)) showHeld(event);
      }

      function detachKeys() {
        window.removeEventListener("keydown", onKeyDown, true);
        window.removeEventListener("keyup", onKeyUp, true);
      }

      function stopRecording(focusId?: string) {
        if (!recording()) return;
        detachKeys();
        edit.stop();
        if (focusId) store.focus(focusId);
      }

      function startRecording(id: string) {
        if (recording() === id) { stopRecording(); return; }
        edit.start(id);
        window.addEventListener("keydown", onKeyDown, true);
        window.addEventListener("keyup", onKeyUp, true);
        store.focus(id);
      }

      use(start).handle(({ id }) => startRecording(id), { signal });
      // 変更済みなら初期値に戻す操作、そうでなければ編集の操作になる。
      use(act).handle(({ id }) => {
        if (!bindings.customized(id) || recording() === id) { startRecording(id); return; }
        detachKeys();
        const other = bindings.resetConflict(id);
        if (other) { edit.stop(); showError(id, `初期値は「${other.label}」で使用中です`); return; }
        bindings.reset(id);
        edit.stop();
        store.focus(id);
      }, { signal });
      use(resetAll).handle(() => {
        detachKeys();
        bindings.resetAll();
        edit.stop();
      }, { signal });

      // 録画中の Esc は、ダイアログを閉じずに録画だけ取り消す。ダイアログが閉じるときも録画を止める。
      document.addEventListener("cancel", event => {
        if (recording()) { event.preventDefault(); stopRecording(); }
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
        if (!now) stopRecording();
        else if (!shown || opened) {
          detachKeys();
          edit.stop();
        }
        shown = now;
      }, { signal });
      signal.addEventListener("abort", detachKeys, { once: true });
      render();
    },
  };
};
