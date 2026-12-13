import { css, defineDerived, defineEach, defineHandler, defineRef, defineStore, html, type StanzaDefinition } from "poetic";
import { radioMenuHooks, radioMenuStore } from "@/store/radio-menu.ts";
import { radioMenuChannel } from "@/radio-menu.channel.ts";
import { icon } from "./icon.ts";

const margin = 8;

/** 1つを選ぶメニュー。位置の決定・外側のクリックと Esc での閉鎖・↑↓の移動までここで持つ。開閉の要求は radio-menu.ts が出す。 */
export const RadioMenu = (): StanzaDefinition => {
  const menu = defineStore(radioMenuStore);
  const view = defineDerived(menu, state => ({ hidden: !state.open, placed: state.placed }));
  const rows = defineEach(menu, state => state.rows, row => row.key);
  const box = defineRef("div");
  const item = defineRef("button");
  const pick = defineHandler(({ use }, event) => {
    const key = use(rows).keyOf(event);
    if (key !== undefined) radioMenuHooks.pick(key);
  });
  return {
    view: html(
      <div class="tool-menu list-view" role="menu" hidden={view.bind.hidden} data-placed={view.bind.placed} ref={box} onClick={pick}>
        {rows.map(row => (
          <button type="button" class="list-row" role="menuitemradio" aria-checked={row.bind.checked} ref={item}>
            <span class="menu-check list-row-icon">{icon("check")}</span>
            <span class="list-row-label">{row.bind.label}</span>
          </button>
        ))}
      </div>,
    ),
    style: css`
      :scope { left: ${radioMenuChannel.var("left")}; top: ${radioMenuChannel.var("top")}; }
      :scope[data-placed="false"] { visibility: hidden; }
    `,
    connect: ({ use, signal }) => {
      const state = use(menu);
      const own = use(box);
      const items = use(rows);
      // 開いた直後、描画された大きさを測って位置を決め、選択中の項目(なければ先頭)へフォーカスする。
      state.subscribe(next => {
        if (!next.open || next.placed || !next.anchor) return;
        const size = own.getBoundingClientRect();
        const { anchor } = next;
        const left = anchor.align === "start" ? anchor.left : anchor.right - size.width;
        const below = anchor.bottom + 4;
        state.actions.place({
          left: Math.max(margin, Math.min(innerWidth - size.width - margin, left)),
          top: below + size.height > innerHeight ? Math.max(margin, anchor.top - 4 - size.height) : below,
        });
        const target = next.rows.find(row => row.checked) ?? next.rows[0];
        if (target) items.ref(target.key, item)?.focus();
      }, { signal });
      // 外側のクリックと Esc で閉じ、↑↓ で項目を移る。
      document.addEventListener("pointerdown", event => {
        if (!state.get().open) return;
        const target = event.target as Node | null;
        if (!own.contains(target) && !radioMenuHooks.owner?.contains(target)) radioMenuHooks.close();
      }, { capture: true, signal });
      document.addEventListener("keydown", event => {
        const { open, rows: all } = state.get();
        if (!open) return;
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          radioMenuHooks.owner?.focus();
          radioMenuHooks.close();
        } else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && all.length) {
          event.preventDefault();
          const keys = all.map(row => row.key);
          const at = keys.findIndex(key => items.ref(key, item)?.contains(document.activeElement));
          items.ref(keys[(at + (event.key === "ArrowDown" ? 1 : keys.length - 1)) % keys.length]!, item)?.focus();
        }
      }, { capture: true, signal });
    },
  };
};
