import { css, defineEach, defineStore, html, type Props, type StanzaDefinition } from "poetic";
import { icon } from "./icon.ts";
import { radioMenuStore } from "@/store/radio-menu.ts";

/** 1つを選ぶメニューの項目。位置・開閉・キー操作は呼び出し側の radio-menu.ts が持つ。 */
export const RadioMenu = (props: Props<{ pick: (key: string) => void }>): StanzaDefinition => {
  const menu = defineStore(radioMenuStore);
  const rows = defineEach(menu, state => state.rows, row => row.key);
  return {
    view: html(
      <div role="none">
        {rows.map(row => (
          <button type="button" class="list-row" role="menuitemradio" aria-checked={row.bind.checked}
            onClick={props.pick.with(row.bind.key)}>
            <span class="menu-check list-row-icon">
              {icon("check")}
            </span>
            <span class="list-row-label">{row.bind.label}</span>
          </button>
        ))}
      </div>,
    ),
    // 行は .tool-menu.list-view（flex・gap）の直接の子として並べる。
    style: css`:scope { display: contents; }`,
  };
};
