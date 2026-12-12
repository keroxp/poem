import { css, defineEach, defineRef, defineStore, html, type Props, type StanzaDefinition } from "poetic";
import type { SettingsTabsOptions } from "@/settings-tabs.ts";
import { settingsTabList } from "@/settings-view.ts";
import { settingsStore } from "@/store/settings.ts";
import { DesignPanel } from "./DesignPanel.tsx";
import { ProofreadingPanel } from "./ProofreadingPanel.tsx";
import { ShortcutsPanel } from "./ShortcutsPanel.tsx";
import { WindowPanel } from "./WindowPanel.tsx";

/** 設定ダイアログの本体。タブの選択と、4つのタブの中身を置く。 */
export const SettingsTabs = (props: Props<SettingsTabsOptions>): StanzaDefinition => {
  const panel = defineStore(settingsStore);
  const tab = defineRef("button");
  const tablist = defineRef("div");
  const tabs = defineEach(panel, state => state.tabs, tab => tab.name);
  return {
    view: html(
      <div class="settings-body">
        <div ref={tablist} class="settings-tabs" role="tablist" aria-label="設定の種類">
          {tabs.map(item => (
            <button ref={tab} type="button" role="tab" id={item.bind.id} aria-controls={item.bind.controls}
              aria-selected={item.bind.selected} tabindex={item.bind.tabIndex} onClick={panel.actions.select.with(item.bind.name)}>
              {item.bind.label}
            </button>
          ))}
        </div>
        <DesignPanel theme={props.bind.theme} hidden={panel.bind.designHidden} />
        <WindowPanel wallpaper={props.bind.wallpaper} background={props.bind.background} hidden={panel.bind.windowHidden} />
        <ShortcutsPanel bindings={props.bind.bindings} hidden={panel.bind.shortcutsHidden} />
        <div class="settings-proofreading" role="tabpanel" id="settings-panel-proofreading" aria-labelledby="settings-tab-proofreading"
          data-settings-panel="proofreading" hidden={panel.bind.proofreadingHidden}>
          <ProofreadingPanel />
        </div>
      </div>,
    ),
    // ダイアログ直下の並び（タブの帯と、伸縮するタブの中身）を保つ。
    style: css`:scope { display: contents; }`,
    connect: ({ use, signal }) => {
      // 選ばれたタブを、開き直したときのために覚えてもらう。
      let selected = use(panel).get().tab;
      use(props).selected(selected);
      use(panel).subscribe(() => {
        const next = use(panel).get().tab;
        if (next === selected) return;
        selected = next;
        use(props).selected(next);
      }, { signal });
      // 左右キーでタブを移る。
      use(tablist).addEventListener("keydown", event => {
        const step = ({ ArrowLeft: -1, ArrowRight: 1 } as Record<string, number>)[event.key];
        if (!step) return;
        event.preventDefault();
        const names = settingsTabList.map(item => item.name);
        const next = names[(names.indexOf(use(panel).get().tab as never) + step + names.length) % names.length]!;
        use(panel).actions.select(next);
        use(tabs).ref(next, tab)?.focus();
      }, { signal });
    },
  };
};
