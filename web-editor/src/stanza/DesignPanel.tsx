import { defineCommand, defineEach, defineHandler, defineRef, defineStore, html, type Props, type StanzaDefinition } from "poetic";
import { readFileInput } from "./file-input.ts";
import type { FieldGroup, FieldRow } from "@/design-view.ts";
import { designCommands } from "@/settings-commands.ts";
import { designStore } from "@/store/design.ts";
import type { ThemeSettings } from "@/theme-settings.ts";

/** 設定項目1つ。値は欄が持つので、状態が変わるたびに ストアの値を欄へ書き、操作は命令でパネルへ送る。 */
const SettingField = (props: Props<{ field: FieldRow }>): StanzaDefinition => {
  const panel = defineStore(designStore);
  const colorInput = defineCommand(designCommands.colorInput);
  const shapeInput = defineCommand(designCommands.shapeInput);
  const settingChange = defineCommand(designCommands.settingChange);
  const fieldCommit = defineCommand(designCommands.fieldCommit);
  const input = defineRef("input");
  const field = props.bind.field;
  const preview = defineHandler(({ use }) => {
    const { kind, key, color } = use(props).field;
    const value = use(input).value;
    if (kind === "color" && color) use(colorInput).send({ color, value });
    else if (kind === "shape" && value !== "" && Number.isFinite(Number(value))) {
      use(shapeInput).send({ key, value: Number(value) });
    }
  });
  const commit = defineHandler(({ use }) => {
    const { kind, key } = use(props).field;
    if (kind === "color" || kind === "shape") { use(fieldCommit).send(); return; }
    const text = use(input).value;
    use(settingChange).send({ key, text, number: text === "" ? NaN : Number(text) });
  });
  return {
    view: html(
      <label><span>{field.bind.label}</span>
        <input ref={input} onInput={preview} onChange={commit}
          type={field.bind.inputType} min={field.bind.min} max={field.bind.max} step={field.bind.step}
          list={field.bind.list} placeholder={field.bind.placeholder} />
      </label>,
    ),
    connect: ({ use, signal }) => {
      function write() {
        const { key, kind } = use(props).field;
        const value = (kind === "shape" ? use(panel).get().shapeValues : use(panel).get().values)[key];
        if (value !== undefined && use(input).value !== value) use(input).value = value;
      }
      let revision = use(panel).get().revision;
      use(panel).subscribe(() => {
        const next = use(panel).get().revision;
        if (next === revision) return;
        revision = next;
        write();
      }, { signal });
      write();
    },
  };
};

const SettingGroup = (props: Props<{ group: FieldGroup }>): StanzaDefinition => {
  const fields = defineEach(props, p => p.group.fields, field => field.key);
  return {
    view: html(
      <fieldset><legend>{props.bind.group.bind.name}</legend>
        <div class="settings-field-list">{fields.map(field => <SettingField field={field.value} />)}</div>
      </fieldset>,
    ),
  };
};

/** 設定の「エディター」タブ。操作は ThemeSettings（theme-settings.ts）に渡し、表示は ストアの状態から描く。 */
export const DesignPanel = (props: Props<{ hidden: boolean; theme: ThemeSettings }>): StanzaDefinition => {
  const panel = defineStore(designStore);
  const fileInput = defineRef("input");
  const importTheme = defineHandler(({ use }) => readFileInput(use(fileInput), file => use(props).theme.importTheme(file)));
  const undoDelete = defineCommand(designCommands.undoDelete);
  const deleteTheme = defineCommand(designCommands.deleteTheme);
  const resetColors = defineCommand(designCommands.resetColors);
  const resetShape = defineCommand(designCommands.resetShape);
  const resetMetrics = defineCommand(designCommands.resetMetrics);
  const colorInput = defineCommand(designCommands.colorInput);
  const shapeInput = defineCommand(designCommands.shapeInput);
  const settingChange = defineCommand(designCommands.settingChange);
  const fieldCommit = defineCommand(designCommands.fieldCommit);
  const select = defineRef("select");
  const selectTheme = defineHandler(({ use }) => use(props).theme.selectTheme(use(select).value));
  const builtin = defineEach(panel, state => state.builtin, option => option.id);
  const installed = defineEach(panel, state => state.installed, option => option.id);
  const themes = defineEach(panel, state => state.userThemes, theme => theme.id);
  const colors = defineEach(panel, state => state.colors, field => field.key);
  const shapes = defineEach(panel, state => state.shapes, field => field.key);
  const groups = defineEach(panel, state => state.groups, group => group.name);
  return {
    view: html(
      <div class="settings-layout" role="tabpanel" id="settings-panel-design" aria-labelledby="settings-tab-design"
        data-settings-panel="design" hidden={props.bind.hidden}>
        <div class="settings-fields">
          <fieldset class="theme-library"><legend>テーマ</legend>
            <label><span>テーマ</span>
              <select ref={select} onChange={selectTheme}>
                <optgroup label="組み込み">{builtin.map(option => <option value={option.bind.id}>{option.bind.name}</option>)}</optgroup>
                <optgroup label="読み込んだテーマ" present={panel.bind.installedHidden.not()}>
                  {installed.map(option => <option value={option.bind.id}>{option.bind.name}</option>)}
                </optgroup>
              </select>
            </label>
            <div class="theme-installed">
              <h3>読み込んだテーマ</h3>
              <ul>
                {themes.map(theme => (
                  <li>
                    <span title={theme.bind.name}>{theme.bind.name}</span>
                    <small>{theme.bind.typeText}</small>
                    <button type="button" aria-label={theme.bind.label} onClick={deleteTheme.send.with({ id: theme.bind.id })}>削除</button>
                  </li>
                ))}
              </ul>
              <p class="theme-empty" hidden={panel.bind.emptyHidden}>テーマの JSON を読み込むと、ここに追加されます。</p>
              <label class="file-button">JSONから読み込む…
                <input ref={fileInput} onChange={importTheme} type="file" accept="application/json,.json" />
              </label>
            </div>
            <div class="theme-status" data-failed={panel.bind.failed} role="status" hidden={panel.bind.statusHidden}>
              <span>{panel.bind.status}</span>
              <button type="button" hidden={panel.bind.undoHidden} onClick={undoDelete.send}>元に戻す</button>
            </div>
          </fieldset>
          <fieldset><legend>配色</legend>
            <div class="settings-field-list">{colors.map(field => <SettingField field={field.value} />)}</div>
            <button type="button" disabled={panel.bind.resetColorsDisabled} onClick={resetColors.send}>テーマの配色に戻す</button>
          </fieldset>
          <fieldset><legend>角丸・余白・枠線（px）</legend>
            <div class="settings-field-list">{shapes.map(field => <SettingField field={field.value} />)}</div>
            <button type="button" disabled={panel.bind.resetShapeDisabled} onClick={resetShape.send}>テーマの形に戻す</button>
          </fieldset>
          <div class="settings-field-list">{groups.map(group => <SettingGroup group={group.value} />)}</div>
          <button type="button" onClick={resetMetrics.send}>文字サイズ・行高・幅を初期値に戻す</button>
        </div>
        <div class="settings-preview" aria-label="表示例">
          <h3>川沿いの散歩</h3>
          <p>橋の向こうで白い鳥が羽を休めていた。</p>
          <blockquote>歩く時間を少し変える。</blockquote>
          <pre>home → riverside</pre>
          <p>
            <span class="note-strong">太字</span> <span class="note-emphasis">斜体</span> <span class="note-underline">下線</span>{" "}
            <span class="note-strike">取り消し線</span> <span class="note-inline-code">code</span> <span class="note-dots">傍点</span>{" "}
            <ruby class="note-ruby">川面<rt>かわも</rt></ruby>
          </p>
          <span class="note-link">リンクの表示例</span>
        </div>
      </div>,
    ),
    connect: ({ use, signal }) => {
      const theme = () => use(props).theme;
      // 選択肢は描き直された後に届くので、選び直しは購読の中で行う。
      const writeSelected = () => {
        const { selected } = use(panel).get();
        if (use(select).value !== selected) use(select).value = selected;
      };
      use(panel).subscribe(writeSelected, { signal });
      writeSelected();

      use(undoDelete).handle(() => theme().undoDelete(), { signal });
      use(deleteTheme).handle(({ id }) => theme().deleteTheme(id), { signal });
      use(resetColors).handle(() => theme().resetColors(), { signal });
      use(resetShape).handle(() => theme().resetShape(), { signal });
      use(resetMetrics).handle(() => theme().resetMetrics(), { signal });
      use(colorInput).handle(({ color, value }) => theme().setColor(color as never, value), { signal });
      use(shapeInput).handle(({ key, value }) => theme().setShape(key, value), { signal });
      use(settingChange).handle(({ key, text, number }) => theme().setTypography(key, text, number), { signal });
      use(fieldCommit).handle(() => theme().sync(), { signal });
    },
  };
};
