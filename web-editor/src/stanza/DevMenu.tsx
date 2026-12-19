import { css, defineDerived, defineEach, defineHandler, defineRef, defineStore, html, type StanzaDefinition } from "poetic";
import { devMenuChannel } from "@/dev-menu.channel.ts";
import { devMenuHooks, devMenuStore } from "@/store/dev-menu.ts";
import { bindMenuDialog, syncMenuDialog } from "@/menu-overlay.ts";
import { icon } from "./icon.ts";

/** 開発用のコンテキストメニュー(ネイティブメニューの代替)。開発サーバーだけで置く。 */
export const DevMenu = (): StanzaDefinition => {
  const menu = defineStore(devMenuStore);
  const view = defineDerived(menu, state => ({ hidden: !state.open, placed: state.placed }));
  const rows = defineEach(menu, state => state.rows, row => row.key);
  const box = defineRef("dialog");
  const pick = defineHandler(({ use }, event) => {
    const key = use(rows).keyOf(event);
    if (key !== undefined) devMenuHooks.pick(key);
  });
  const closed = defineHandler(({ use }) => {
    if (use(menu).get().open) use(menu).actions.hide();
  });
  return {
    view: html(
      <dialog class="dev-note-menu" role="menu" hidden={view.bind.hidden} data-placed={view.bind.placed}
        ref={box} onClick={pick} onClose={closed}>
        {rows.map(row => (
          <div class="item">
            <hr hidden={row.bind.kind.is("rule").not()} />
            <button type="button" role="menuitem" hidden={row.bind.kind.is("rule")} data-kind={row.bind.kind}>
              <span hidden={row.bind.kind.is("back").not()}>{icon("chevronLeft")}</span>
              <span>{row.bind.label}</span>
              <span hidden={row.bind.kind.is("drill").not()}>{icon("chevronRight")}</span>
            </button>
          </div>
        ))}
      </dialog>,
    ),
    style: css`
      :scope {
        position: fixed; inset: auto; margin: 0; z-index: calc(var(--overlay-z-menu) + 1); left: ${devMenuChannel.var("left")}; top: ${devMenuChannel.var("top")};
        min-width: 180px; padding: var(--overlay-small-padding); font: inherit; font-size: var(--list-font-size);
      }
      :scope::backdrop { background: transparent; }
      :scope:focus-visible { outline: 0; }
      :scope[hidden] { display: none; }
      :scope[data-placed="false"] { visibility: hidden; }
      .item { display: contents; }
      [hidden] { display: none; }
      hr { margin: 4px 0; }
      button { display: flex; align-items: center; justify-content: flex-start; gap: 4px; width: 100%; padding: 6px 10px; text-align: left;
        border: 0; background: transparent; color: inherit; font: inherit; cursor: default; }
      button[data-kind="drill"] { justify-content: space-between; }
    `,
    connect: ({ use, signal }) => {
      const state = use(menu);
      const own = use(box);
      state.subscribe(next => {
        // showModal() で開くことで、設定ダイアログ等のモーダル上でも inert にならず操作できる。
        syncMenuDialog(own, next.open);
        if (!next.open || next.placed) return;
        const size = own.getBoundingClientRect();
        // 画面下端・右端のボタンでもはみ出さないよう、ネイティブメニューと同じく内側に寄せる。
        state.actions.place({
          left: Math.max(0, Math.min(next.left, innerWidth - size.width)),
          top: Math.max(0, next.top + size.height > innerHeight ? next.top - size.height : next.top),
        });
      }, { signal });
      bindMenuDialog(own, () => state.actions.hide(), signal);
    },
  };
};
