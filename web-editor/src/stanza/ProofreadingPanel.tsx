import { defineCommand, defineDerived, defineEach, defineRef, defineState, defineStore, html, type StanzaDefinition } from "poetic";
import { readFileInput } from "./file-input.ts";
import { confirmDialog } from "@/confirm-dialog.ts";
import { notationRules } from "@/notation-config.ts";
import { addRules, maxRules, parseRules, removeRule, ruleProblem } from "@/notation-rules.ts";
import { ruleKeyPrefix, ruleListLimit, ruleListState } from "@/proofreading-view.ts";
import { proofreadingCommands } from "@/settings-commands.ts";
import { icon } from "./icon.ts";
import { settingsStore } from "@/store/settings.ts";

const maxRuleFileSize = 256 * 1024;
const ruleFileTypes = ".tsv,.csv,.txt,.json,text/tab-separated-values,text/csv,text/plain,application/json";

/** 設定の「校正」タブ。表記揺れのルールの追加・読み込み・絞り込み・削除を行う。入力欄の値は欄が持つ。 */
export const ProofreadingPanel = (): StanzaDefinition => {
  // defineEach は defineDerived を入力にできないため、条件と表示行を一度に更新する。
  const [panel, listActions] = defineState(ruleListState([], "", ruleListLimit), {
    update: (_, next: ReturnType<typeof ruleListState>) => next,
  });
  const [status, statusActions] = defineState({ message: "", failed: false }, {
    show: (_, next: { message: string; failed: boolean }) => next,
  });
  const notice = defineDerived(status, state => ({ hidden: !state.message }));
  const settings = defineStore(settingsStore);
  const remove = defineCommand(proofreadingCommands.remove);
  const more = defineCommand(proofreadingCommands.more);
  const clear = defineCommand(proofreadingCommands.clear);
  const fileInput = defineRef("input");
  const filterRules = defineCommand(proofreadingCommands.filter);
  const add = defineCommand(proofreadingCommands.add);
  const load = defineCommand(proofreadingCommands.importFile);
  const actual = defineRef("input");
  const replacement = defineRef("input");
  const filter = defineRef("input");
  const clearButton = defineRef("button");
  const removeButton = defineRef("button");
  const rows = defineEach(panel, state => state.rows, row => row.key);
  return {
    view: html(
      <fieldset class="proofreading-section"><legend>表記揺れ</legend>
        <p class="proofreading-help">本文から「検出する表記」を探し、「置換後」への修正を提案します。同じ表記のルールを追加すると置換後を更新します。</p>
        <form onSubmit={add.send.on({ prevent: true })} class="proofreading-add">
          <label>検出する表記<input ref={actual} type="text" name="actual" maxlength="64" autocomplete="off" required /></label>
          <label>置換後<input ref={replacement} type="text" name="replacement" maxlength="64" autocomplete="off" required /></label>
          <button type="submit">追加</button>
        </form>
        <div class="proofreading-import">
          <label class="file-button">ファイルから読み込む…
            <input ref={fileInput} onChange={load.send} type="file" accept={ruleFileTypes} />
          </label>
          <span class="proofreading-hint">タブ区切り・カンマ区切り（1行に「検出する表記, 置換後」）または JSON（256KBまで）</span>
        </div>
        <p class="proofreading-status" data-failed={status.bind.failed} role="status" hidden={notice.bind.hidden}>{status.bind.message}</p>
        <div class="proofreading-list">
          <div class="proofreading-toolbar">
            <input ref={filter} onInput={filterRules.send} type="search" placeholder="ルールを絞り込む" aria-label="ルールを絞り込む" />
            <span class="proofreading-count">{panel.bind.count}</span>
          </div>
          <ul>
            {rows.map(row => (
              <li>
                <span class="proofreading-rule-text" title={row.bind.text}>{row.bind.text}</span>
                <span class="proofreading-rule-actions">
                  <button ref={removeButton} type="button" class="list-row-action" title={row.bind.label} aria-label={row.bind.label}
                    onClick={remove.send.with({ key: row.bind.key })}>
                    {icon("trash")}
                  </button>
                </span>
              </li>
            ))}
          </ul>
          <button type="button" hidden={panel.bind.moreHidden} onClick={more.send}>もっと見る</button>
          <p class="proofreading-empty" hidden={panel.bind.emptyHidden}>{panel.bind.emptyText}</p>
        </div>
        <div class="proofreading-footer">
          <button ref={clearButton} type="button" disabled={panel.bind.clearDisabled} onClick={clear.send}>すべてのルールを削除</button>
        </div>
      </fieldset>,
    ),
    connect: ({ use, signal }) => {
      const list = use(rows);

      const showStatus = (message: string, failed = false) => use(statusActions).show({ message, failed });

      function render(query = use(panel).get().query, limit = use(panel).get().limit) {
        // 一覧を作り直すとフォーカスが外れるので、操作中の行の位置を覚えて、描き直した後に戻す。
        const keys = use(panel).get().rows.map(row => row.key);
        const focused = keys.findIndex(key => list.ref(key, removeButton)?.contains(document.activeElement));
        const focusKey = focused < 0 ? undefined : keys[focused];
        const wasFooter = use(clearButton).contains(document.activeElement);
        use(listActions).update(ruleListState(notationRules.rules, query, limit));
        if (focusKey === undefined && !wasFooter) return;
        const now = use(panel).get().rows.map(row => row.key);
        if (focusKey === undefined) {
          if (!use(clearButton).contains(document.activeElement) && now.length === 0) use(filter).focus();
          return;
        }
        // 削除された行の位置を引き継ぐ。末尾なら前の行、一覧が空なら絞り込み欄へ戻す。
        const target = now.includes(focusKey) ? focusKey : now[Math.min(focused, now.length - 1)];
        (target === undefined ? use(filter) : list.ref(target, removeButton) ?? use(filter)).focus();
      }

      // 反映して、保存できなかったときはその旨を知らせる。
      function apply(next: typeof notationRules.rules, message: string) {
        const saved = notationRules.set(next);
        showStatus(saved ? message : `${message}\n保存できませんでした。この起動中だけ有効です`, !saved);
      }

      async function importFile(file: File) {
        if (file.size > maxRuleFileSize) { showStatus("読み込めません: ファイルが大きすぎます（256KBまで）", true); return; }
        let text: string;
        const bytes = await file.arrayBuffer();
        try {
          text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        } catch {
          text = new TextDecoder("shift_jis").decode(bytes); // Excel が書き出す CSV など
        }
        const { rules, problems } = parseRules(text);
        const notes = problems.length
          ? "\n" + problems.slice(0, 6).join("\n") + (problems.length > 6 ? `\n…ほか${problems.length - 6}件` : "") : "";
        if (!rules.length) { showStatus("読み込めるルールがありません。" + notes, true); return; }
        const result = addRules(notationRules.rules, rules);
        const changed = result.added + result.updated > 0;
        const saved = changed ? notationRules.set(result.rules) : true;
        const parts = [`${result.added}件を追加`, ...(result.updated ? [`${result.updated}件を更新`] : [])];
        const skipped = rules.length - result.added - result.updated;
        if (skipped) parts.push(`${skipped}件は登録済みのため変更なし`);
        if (result.overflow) parts.push(`${result.overflow}件は上限（${maxRules.toLocaleString("ja")}件）のため追加できず`);
        showStatus(`${file.name} から読み込みました: ${parts.join("、")}${notes}` +
          (saved ? "" : "\n保存できませんでした。この起動中だけ有効です"), problems.length > 0 || result.overflow > 0 || !saved);
      }

      async function clearAll() {
        const count = notationRules.rules.length;
        if (!await confirmDialog({ title: "校正ルールをすべて削除しますか？", message: `${count.toLocaleString("ja")}件のルールをすべて削除します。`, confirmLabel: "削除", destructive: true })) return;
        apply([], `${count.toLocaleString("ja")}件のルールを削除しました`);
      }

      use(filterRules).handle(() => render(use(filter).value, ruleListLimit), { signal });
      use(add).handle(() => {
        const from = use(actual).value.trim(), to = use(replacement).value.trim();
        const problem = ruleProblem(from, to);
        if (problem) { showStatus(`追加できません: ${problem}`, true); return; }
        const result = addRules(notationRules.rules, [{ actual: from, replacement: to }]);
        if (result.overflow) { showStatus(`追加できません: ルールは${maxRules.toLocaleString("ja")}件までです`, true); return; }
        use(filter).value = "";
        if (use(panel).get().query) render("");
        use(actual).value = "";
        use(replacement).value = "";
        apply(result.rules, result.updated ? `「${from}」のルールを更新しました` : `「${from}」を追加しました`);
        use(actual).focus();
      }, { signal });
      use(remove).handle(({ key }) => apply(removeRule(notationRules.rules, key.slice(ruleKeyPrefix.length)),
        `「${key.slice(ruleKeyPrefix.length)}」を削除しました`), { signal });
      use(more).handle(() => {
        const { query, limit } = use(panel).get();
        render(query, limit + ruleListLimit);
      }, { signal });
      use(clear).handle(() => { void clearAll(); }, { signal });
      use(load).handle(() => readFileInput(use(fileInput), importFile), { signal });

      signal.addEventListener("abort", notationRules.subscribe(render), { once: true });
      // ダイアログを開くたびに、絞り込みと状態表示を戻す。
      let session = use(settings).get().session;
      use(settings).subscribe(() => {
        const next = use(settings).get().session;
        if (next === session) return;
        session = next;
        use(filter).value = "";
        showStatus("");
        render("", ruleListLimit);
      }, { signal });
      render();
    },
  };
};
