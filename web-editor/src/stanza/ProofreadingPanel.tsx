import { defineEach, defineStore, html, type Props, type StanzaDefinition } from "poetic";
import { icon } from "./icon.ts";
import { proofreadingStore } from "@/store/proofreading.ts";

/** 設定の「校正」タブ。入力欄の値・ファイル読み込み・絞り込みは proofreading-settings.ts が持つ。 */
export const ProofreadingPanel = (props: Props<{
  remove(args: { key: string }): void;
  more(): void;
  clear(): void;
  importRules(): void;
}>): StanzaDefinition => {
  const panel = defineStore(proofreadingStore);
  const rows = defineEach(panel, state => state.rows, row => row.key);
  return {
    view: html(
      <fieldset class="proofreading-section"><legend>表記揺れ</legend>
        <p class="proofreading-help">本文から「検出する表記」を探し、「置換後」への修正を提案します。同じ表記のルールを追加すると置換後を更新します。</p>
        <form class="proofreading-add" data-rule-form>
          <label>検出する表記<input type="text" name="actual" maxlength="64" autocomplete="off" required /></label>
          <label>置換後<input type="text" name="replacement" maxlength="64" autocomplete="off" required /></label>
          <button type="submit">追加</button>
        </form>
        <div class="proofreading-import">
          <button type="button" onClick={props.importRules}>ファイルから読み込む…</button>
          <span class="proofreading-hint">タブ区切り・カンマ区切り（1行に「検出する表記, 置換後」）または JSON（256KBまで）</span>
          <input type="file" accept=".tsv,.csv,.txt,.json,text/tab-separated-values,text/csv,text/plain,application/json" data-rule-file hidden />
        </div>
        <p class="proofreading-status" data-failed={panel.bind.failed} role="status" hidden={panel.bind.statusHidden}>{panel.bind.status}</p>
        <div class="proofreading-list">
          <div class="proofreading-toolbar">
            <input type="search" placeholder="ルールを絞り込む" aria-label="ルールを絞り込む" data-rule-filter />
            <span class="proofreading-count">{panel.bind.count}</span>
          </div>
          <ul>
            {rows.map(row => (
              <li>
                <span class="proofreading-rule-text" title={row.bind.text}>{row.bind.text}</span>
                <span class="proofreading-rule-actions">
                  <button type="button" class="list-row-action" title={row.bind.label} aria-label={row.bind.label}
                    data-focus-key={row.bind.key} onClick={props.remove.with({ key: row.bind.key })}>
                    {icon("trash")}
                  </button>
                </span>
              </li>
            ))}
          </ul>
          <button type="button" hidden={panel.bind.moreHidden} onClick={props.more}>もっと見る</button>
          <p class="proofreading-empty" hidden={panel.bind.emptyHidden}>{panel.bind.emptyText}</p>
        </div>
        <div class="proofreading-footer">
          <button type="button" data-clear-rules disabled={panel.bind.clearDisabled} onClick={props.clear}>すべてのルールを削除</button>
        </div>
      </fieldset>,
    ),
  };
};
