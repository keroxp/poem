import { css, defineContext, defineEach, defineHandler, defineRef, defineStore, html, watch, type StanzaDefinition } from "poetic";
import { settingsContext } from "@/settings-tabs.ts";
import { settingsStore } from "@/store/settings.ts";
import { DesignPanel } from "./DesignPanel.tsx";
import { IntegrationsPanel } from "./IntegrationsPanel.tsx";
import { ProofreadingPanel } from "./ProofreadingPanel.tsx";
import { ShortcutsPanel } from "./ShortcutsPanel.tsx";
import { WindowPanel } from "./WindowPanel.tsx";

/** 設定ダイアログの本体。タブの選択と、各タブの中身を置く。 */
export const SettingsTabs = (): StanzaDefinition => {
  const ctx = defineContext(settingsContext);
  const panel = defineStore(settingsStore);
  const tab = defineRef("button");
  const tabs = defineEach(panel, state => state.tabs, tab => tab.name);
  const moveTab = defineHandler<KeyboardEvent>(({ use }, event) => {
    const step = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (!step) return;
    event.preventDefault();
    const { tabs: items, tab: selected } = use(panel).get();
    const names = items.map(item => item.name);
    const next = names[(names.indexOf(selected) + step + names.length) % names.length]!;
    use(panel).actions.select(next);
    use(tabs).ref(next, tab)?.focus();
  });
  return {
    view: html(
      <div class="settings-body">
        <div onkeydown={moveTab} class="settings-tabs" role="tablist" aria-label="設定の種類">
          {tabs.map(item => (
            <button ref={tab} type="button" role="tab" id={item.bind.id} aria-controls={item.bind.controls}
              aria-selected={item.bind.selected} tabindex={item.bind.tabIndex} onclick={panel.actions.select.with(item.bind.name)}>
              {item.bind.label}
            </button>
          ))}
        </div>
        <DesignPanel hidden={panel.bind.designHidden} />
        <WindowPanel hidden={panel.bind.windowHidden} />
        <ShortcutsPanel hidden={panel.bind.shortcutsHidden} />
        <div class="settings-proofreading" role="tabpanel" id="settings-panel-proofreading" aria-labelledby="settings-tab-proofreading"
          data-settings-panel="proofreading" hidden={panel.bind.proofreadingHidden}>
          <ProofreadingPanel />
        </div>
        <div class="settings-integrations" role="tabpanel" id="settings-panel-integrations" aria-labelledby="settings-tab-integrations"
          data-settings-panel="integrations" hidden={panel.bind.integrationsHidden}>
          <IntegrationsPanel />
        </div>
      </div>,
    ),
    // ダイアログ直下の並び（タブの帯と、伸縮するタブの中身）を保つ。
    style: css`:scope { display: contents; }`,
    connect: ({ use, signal }) => {
      // 選ばれたタブを、開き直したときのために覚えてもらう。
      watch(use(panel), s => s.tab, next => use(ctx).selected(next), { signal, immediate: true });
    },
  };
};
