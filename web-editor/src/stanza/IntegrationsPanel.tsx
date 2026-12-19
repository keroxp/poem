import { defineCommand, defineState, defineStore, html, type Props, type StanzaDefinition } from "poetic";
import { integrationsViewState } from "@/integrations-view.ts";
import { integrationsCommands } from "@/settings-commands.ts";
import { settingsStore } from "@/store/settings.ts";
import type { CliInstallStatus, PoemDesktop } from "@/types.ts";

/** 設定の「外部連携」タブ。poem コマンド（CLI）の PATH インストールとアンインストールを行う。 */
export const IntegrationsPanel = (props: Props<{ desktop: PoemDesktop }>): StanzaDefinition => {
  const [view, viewActions] = defineState(integrationsViewState(null, true), {
    update: (_, next: ReturnType<typeof integrationsViewState>) => next,
  });
  const settings = defineStore(settingsStore);
  const install = defineCommand(integrationsCommands.install);
  const uninstall = defineCommand(integrationsCommands.uninstall);

  return {
    view: html(
      <fieldset class="integrations-section" aria-busy={view.bind.busy}><legend>poem コマンド</legend>
        <p class="integrations-help">ターミナルや AI から、Poem でファイルを開いたり設定を変更したりできます。</p>
        <div class="integrations-summary">
          <span class="integrations-state" data-kind={view.bind.stateKind}>{view.bind.stateLabel}</span>
          <code class="integrations-path">{view.bind.targetPath}</code>
        </div>
        <p class="integrations-current" hidden={view.bind.currentTargetHidden}>
          現在の場所: <code>{view.bind.currentTarget}</code>
        </p>
        <div class="integrations-actions">
          <button type="button" hidden={view.bind.installHidden} disabled={view.bind.installDisabled} onClick={install.send}>
            {view.bind.installLabel}
          </button>
          <button type="button" hidden={view.bind.uninstallHidden} disabled={view.bind.uninstallDisabled} onClick={uninstall.send}>
            削除
          </button>
        </div>
        <p class="integrations-status" data-failed={view.bind.failed} role="status" hidden={view.bind.messageHidden}>{view.bind.message}</p>
        <div class="integrations-examples">
          <p class="integrations-examples-title">使い方の例</p>
          <ul>
            <li><code>poem README.md</code><span>ファイルを Poem で開く</span></li>
            <li><code>poem --help</code><span>使い方を見る</span></li>
            <li><code>poem schema</code><span>設定できる項目を見る</span></li>
            <li><code>poem settings get</code><span>いまの設定を見る</span></li>
          </ul>
        </div>
      </fieldset>,
    ),
    connect: ({ use, signal }) => {
      let lastStatus: CliInstallStatus | null = null;
      let busy = false;
      const desktop = use(props).desktop;

      function render(message = "", failed = false) {
        use(viewActions).update(integrationsViewState(lastStatus, busy, message, failed));
      }

      async function refresh(message = "", failed = false) {
        if (busy) return;
        if (!desktop.cli) {
          lastStatus = null;
          busy = false;
          render(message, failed);
          return;
        }
        busy = true;
        render(message, failed);
        try {
          lastStatus = await desktop.cli("status");
          busy = false;
          if (!signal.aborted) render(message, failed);
        } catch (error) {
          busy = false;
          if (!signal.aborted) render(`状態を取得できませんでした: ${String((error as Error)?.message || error)}`, true);
        }
      }

      async function act(kind: "install" | "uninstall") {
        if (!desktop.cli || busy) return;
        busy = true;
        render("");
        try {
          lastStatus = await desktop.cli(kind);
          busy = false;
          if (!signal.aborted) {
            render(kind === "install"
              ? "poem コマンドをインストールしました"
              : "poem コマンドを削除しました");
          }
        } catch (error) {
          busy = false;
          const raw = String((error as Error)?.message || error);
          // Electron IPC エラーの前置文言を取り除いて見やすくする。
          const cleaned = raw.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, "");
          if (!signal.aborted) render(cleaned, true);
        }
      }

      use(install).handle(() => { void act("install"); }, { signal });
      use(uninstall).handle(() => { void act("uninstall"); }, { signal });

      // ダイアログを開き直すたび、またはこのタブを選んだときに最新状態を確認する。
      let seenSession = use(settings).get().session;
      let seenTab = use(settings).get().tab;
      use(settings).subscribe(() => {
        const current = use(settings).get();
        if (current.session !== seenSession || (current.tab === "integrations" && seenTab !== "integrations")) {
          seenSession = current.session;
          seenTab = current.tab;
          void refresh();
        } else {
          seenTab = current.tab;
        }
      }, { signal });

      void refresh();
    },
  };
};
