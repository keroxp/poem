import { defineEach, defineStore, html, type Props, type StanzaDefinition } from "poetic";
import { outlineStore } from "@/store/outline.ts";

export const OutlineList = (props: Props<{ jump(index: number): void }>): StanzaDefinition => {
  const outline = defineStore(outlineStore);
  const rows = defineEach(outline, state => state.rows, row => `${row.index}:${row.level}:${row.text}`);
  return {
    view: html(
      <ol class="outline-list list-view">
        {rows.map(row => (
          <li data-level={row.bind.level}>
            <button type="button" class="list-row" title={row.bind.text} aria-current={row.bind.current}
              onClick={props.jump.with(row.bind.index)}>
              <span class="list-row-label">{row.bind.text}</span>
            </button>
          </li>
        ))}
      </ol>,
    ),
  };
};
