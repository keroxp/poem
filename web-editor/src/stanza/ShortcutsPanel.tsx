import { css, defineEach, defineStore, html, type Props, type StanzaDefinition } from "poetic";
import { icon } from "./icon.ts";
import { keySymbols, type Chip, type ShortcutRowState } from "@/shortcut-view.ts";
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
  start(args: { id: string }): void;
  act(args: { id: string }): void;
}>): StanzaDefinition => {
  const chips = defineEach(props, p => p.chips, chip => chip.key);
  return {
    view: html(
      <div class="shortcut-row" data-command={props.bind.id} data-customized={props.bind.customized}>
        <span>{props.bind.label}</span>
        <button type="button" class="shortcut-keys" title={props.bind.keysTitle} aria-label={props.bind.keysLabel}
          data-recording={props.bind.recording} data-empty={props.bind.empty} data-error={props.bind.error}
          onClick={props.start.with({ id: props.bind.id })}>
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
          onClick={props.act.with({ id: props.bind.id })}>
          {icon("reset", { present: props.bind.resets })}
          {icon("edit", { present: props.bind.resets.not() })}
        </button>
      </div>,
    ),
  };
};

const ShortcutGroup = (props: Props<{
  name: string;
  rows: ShortcutRowState[];
  start(args: { id: string }): void;
  act(args: { id: string }): void;
}>): StanzaDefinition => {
  const rows = defineEach(props, p => p.rows, row => row.id);
  return {
    view: html(
      <fieldset class="shortcut-group">
        <legend>{props.bind.name}</legend>
        <div class="shortcut-rows">
        {rows.map(row => <ShortcutRow id={row.bind.id} label={row.bind.label} customized={row.bind.customized} recording={row.bind.recording}
          empty={row.bind.empty} error={row.bind.error} chips={row.bind.chips} keysLabel={row.bind.keysLabel}
          keysTitle={row.bind.keysTitle} resets={row.bind.resets} actionLabel={row.bind.actionLabel} start={props.start} act={props.act} />)}
        </div>
      </fieldset>,
    ),
  };
};

/** 設定の「キーボードショートカット」タブ。録画中のキー入力と保存は shortcuts-settings.ts が持つ。 */
export const ShortcutsPanel = (props: Props<{
  start(args: { id: string }): void;
  act(args: { id: string }): void;
  resetAll(): void;
}>): StanzaDefinition => {
  const panel = defineStore(shortcutsStore);
  const groups = defineEach(panel, state => state.groups, group => group.name);
  return {
    view: html(
      <div class="shortcut-panel">
        <p class="shortcut-help">キーをクリックして、割り当てたいキーの組み合わせを押します。Esc で取り消します。</p>
        <div class="shortcut-groups">
          {groups.map(group => <ShortcutGroup name={group.bind.name} rows={group.bind.rows} start={props.start} act={props.act} />)}
        </div>
        <button type="button" class="shortcut-reset" disabled={panel.bind.resetDisabled} onClick={props.resetAll}>すべて初期値に戻す</button>
      </div>,
    ),
    // 親の .settings-shortcuts（グリッド）の直接の子として並べる。
    style: css`:scope { display: contents; }`,
  };
};
