// 設定の「校正」タブ。一覧・状態表示は ProofreadingPanel スタンザ（初回に Poetic ごと遅延読み込み）、
// 入力欄の値・ファイル読み込み・絞り込み・フォーカスの戻しはここで持つ。
import { confirmDialog } from "./confirm-dialog.ts";
import { $ } from "./dom.ts";
import { notationRules } from "./notation-config.ts";
import { addRules, maxRules, parseRules, removeRule, ruleProblem } from "./notation-rules.ts";

const maxRuleFileSize = 256 * 1024;
const ruleListLimit = 200;
const keyPrefix = "rule:";

export function installProofreading(panel: HTMLElement, isOpen: () => boolean) {
  let ruleLimit = ruleListLimit;
  let ready: Promise<ReturnType<typeof wire>> | undefined;
  let controller: ReturnType<typeof wire> | undefined;

  const load = () => ready ??= (async () => {
    const [{ root }, { ProofreadingPanel }, { proofreadingStore }] = await Promise.all([
      import("./poetic-root.ts"), import("./stanza/ProofreadingPanel.tsx"), import("./store/proofreading.ts"),
    ]);
    const store = proofreadingStore.actions;
    root.mount(ProofreadingPanel, panel, {
      props: {
        remove: ({ key }: { key: string }) => remove(key.slice(keyPrefix.length)),
        more: () => { ruleLimit += ruleListLimit; render(); },
        clear: () => clearAll(),
        importRules: () => $<HTMLInputElement>("[data-rule-file]", panel).click(),
      },
    });
    return controller = wire(store);
  })().catch(error => {
    ready = undefined;
    throw error;
  });

  function wire(store: { sync(next: Partial<import("./store/proofreading.ts").ProofreadingState>): void }) {
    const ruleForm = $<HTMLFormElement>("[data-rule-form]", panel);
    const ruleFile = $<HTMLInputElement>("[data-rule-file]", panel);
    const ruleFilter = $<HTMLInputElement>("[data-rule-filter]", panel);
    const clearRules = $<HTMLButtonElement>("[data-clear-rules]", panel);
    const ruleList = $("ul", panel);

    function showStatus(message: string, failed = false) {
      store.sync({ status: message, failed: String(failed), statusHidden: !message });
    }

    function render() {
      // 一覧を作り直すとフォーカスが外れるので、操作中の要素を覚えて戻す。
      const active = document.activeElement as HTMLElement | null;
      const focusKey = active && ruleList.contains(active) ? active.dataset.focusKey : undefined;
      const focusIndex = focusKey ? [...ruleList.children].findIndex(item => item.contains(active)) : -1;
      const wasFooter = active === clearRules;
      const { rules } = notationRules;
      const query = ruleFilter.value.trim();
      const matched = query ? rules.filter(rule => rule.actual.includes(query) || rule.replacement.includes(query)) : rules;
      store.sync({
        count: `全${rules.length.toLocaleString("ja")}件`,
        rows: matched.slice(0, ruleLimit).map(rule => ({
          key: keyPrefix + rule.actual,
          text: `${rule.actual} → ${rule.replacement}`,
          label: `「${rule.actual}」のルールを削除`,
        })),
        moreHidden: matched.length <= ruleLimit,
        emptyText: rules.length ? "該当するルールはありません。" : "ルールがありません。",
        emptyHidden: matched.length > 0,
        clearDisabled: !rules.length,
      });
      if (focusKey || (wasFooter && clearRules.disabled)) {
        // 削除された行の位置を引き継ぐ。末尾なら前の行、一覧が空なら絞り込み欄へ戻す。
        const neighbor = focusIndex < 0 ? null : ruleList.children.item(Math.min(focusIndex, ruleList.children.length - 1));
        (ruleList.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(focusKey ?? "")}"]`) ??
          neighbor?.querySelector<HTMLElement>("[data-focus-key]") ?? ruleFilter).focus();
      }
    }

    // 反映して、保存できなかったときはその旨を知らせる。
    function apply(next: typeof notationRules.rules, message: string) {
      const saved = notationRules.set(next);
      showStatus(saved ? message : `${message}\n保存できませんでした。この起動中だけ有効です`, !saved);
    }

    ruleFilter.addEventListener("input", () => { ruleLimit = ruleListLimit; render(); });
    ruleForm.addEventListener("submit", event => {
      event.preventDefault();
      const data = new FormData(ruleForm);
      const actual = String(data.get("actual")).trim(), replacement = String(data.get("replacement")).trim();
      const problem = ruleProblem(actual, replacement);
      if (problem) { showStatus(`追加できません: ${problem}`, true); return; }
      const result = addRules(notationRules.rules, [{ actual, replacement }]);
      if (result.overflow) { showStatus(`追加できません: ルールは${maxRules.toLocaleString("ja")}件までです`, true); return; }
      ruleFilter.value = "";
      ruleForm.reset();
      apply(result.rules, result.updated ? `「${actual}」のルールを更新しました` : `「${actual}」を追加しました`);
      $<HTMLInputElement>("[name=actual]", ruleForm).focus();
    });
    ruleFile.addEventListener("change", async () => {
      const [file] = ruleFile.files!;
      ruleFile.value = "";
      if (!file) return;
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
    });

    return {
      render,
      showStatus,
      reset() { ruleFilter.value = ""; ruleLimit = ruleListLimit; showStatus(""); },
      remove(actual: string) {
        apply(removeRule(notationRules.rules, actual), `「${actual}」を削除しました`);
      },
      async clearAll() {
        const count = notationRules.rules.length;
        if (!await confirmDialog({ title: "校正ルールをすべて削除しますか？", message: `${count.toLocaleString("ja")}件のルールをすべて削除します。`, confirmLabel: "削除", destructive: true })) return;
        apply([], `${count.toLocaleString("ja")}件のルールを削除しました`);
      },
    };
  }

  const render = () => controller?.render();
  const remove = (actual: string) => controller?.remove(actual);
  const clearAll = () => controller?.clearAll();

  notationRules.subscribe(() => { if (isOpen()) render(); });

  return {
    /** タブを開いたとき。初回は読み込んでから描く。 */
    async show() {
      const ready = await load();
      ready.render();
    },
    /** ダイアログを開くたびに、絞り込みと状態表示を戻す。 */
    reset() {
      ruleLimit = ruleListLimit;
      controller?.reset();
    },
  };
}
