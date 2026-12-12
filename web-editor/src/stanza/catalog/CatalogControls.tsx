import { css, defineRef, defineStore, html, type StanzaDefinition } from "poetic";
import { entries } from "@/catalog/entries.ts";
import { themes } from "@/catalog/presentation.ts";
import { catalogStore } from "@/store/catalog.ts";
import { CatalogCount } from "./CatalogCount.tsx";

const categories = [...new Set(entries.map((entry) => entry.category))];

export const CatalogControls = (): StanzaDefinition => {
  const catalog = defineStore(catalogStore);
  const search = defineRef("input");
  const category = defineRef("select");
  const theme = defineRef("select");
  const status = defineRef("select");

  return {
    view: html(
      <div class="catalog-controls">
        <label>
          部品を検索
          <input ref={search} id="catalog-search" type="search" placeholder="名前・クラス名・使用箇所" />
        </label>
        <label>
          分類
          <select ref={category} id="catalog-category">
            <option value="">すべて</option>
            {categories.map((name) => (
              <option value={name}>{name}</option>
            ))}
          </select>
        </label>
        <label>
          見本のテーマ
          <select ref={theme} id="catalog-theme">
            {themes.map((item) => (
              <option value={item.id} selected={item.id === "paper"}>
                {item.theme.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          定義の状態
          <select ref={status} id="catalog-status">
            <option value="">すべて</option>
            <option>共通定義あり</option>
            <option>箇所別定義</option>
            <option>環境依存</option>
          </select>
        </label>
        <CatalogCount />
      </div>,
    ),
    style: css`
      :scope {
        display: flex;
        align-items: end;
        flex-wrap: wrap;
        gap: 14px;
        max-width: 1208px;
        margin: auto;
        padding: 20px 24px;
      }
      :scope label {
        display: grid;
        gap: 4px;
        font-size: 12px;
      }
      :scope label:first-child {
        flex: 1;
        min-width: 200px;
      }
      input,
      select,
      button {
        font: inherit;
        color: inherit;
      }
      :scope input,
      :scope select {
        min-height: 34px;
        border: 1px solid var(--catalog-border);
        border-radius: 4px;
        padding: 4px 8px;
        background: var(--catalog-surface);
      }
      :scope output {
        margin-left: auto;
        padding-bottom: 6px;
        color: var(--catalog-muted);
      }
      @media (max-width: 700px) {
        :scope {
          padding-inline: 14px;
        }
      }
    `,
    connect: ({ use, signal }) => {
      const { actions } = use(catalog);
      const filter = () =>
        actions.filter({
          search: use(search).value,
          category: use(category).value,
          status: use(status).value,
        });
      use(search).addEventListener("input", filter, { signal });
      use(category).addEventListener("change", filter, { signal });
      use(status).addEventListener("change", filter, { signal });
      use(theme).addEventListener("change", () => actions.selectTheme(use(theme).value), { signal });
    },
  };
};
