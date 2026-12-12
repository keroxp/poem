import { css, defineEach, defineStore, html, type StanzaDefinition } from "poetic";
import { themeTokens } from "@/catalog/presentation.ts";
import { catalogStore } from "@/store/catalog.ts";

export const CatalogTokens = (): StanzaDefinition => {
  const catalog = defineStore(catalogStore);
  const colors = defineEach(
    catalog,
    (state) => themeTokens.get(state.theme)!.colors,
    (item) => item.name,
  );
  const shapes = defineEach(
    catalog,
    (state) => themeTokens.get(state.theme)!.shapes,
    (item) => item.name,
  );
  return {
    view: html(
      <section id="catalog-tokens" aria-labelledby="tokens-title">
        <h2 id="tokens-title">基礎トークン</h2>
        <div id="catalog-colors">
          {colors.map((color) => (
            <div class="catalog-swatch">
              <svg aria-hidden="true">
                <rect width="100%" height="100%" fill={color.bind.value} />
              </svg>
              <div>
                <code>{color.bind.name}</code>
                <small>{color.bind.value}</small>
              </div>
            </div>
          ))}
        </div>
        <div id="catalog-shapes">
          {shapes.map((shape) => (
            <code>{shape.bind.label}</code>
          ))}
        </div>
      </section>,
    ),
    style: css`
      #catalog-colors {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(165px, 1fr));
        gap: 10px;
      }
      .catalog-swatch {
        display: flex;
        gap: 8px;
        align-items: center;
        padding: 7px 0;
      }
      .catalog-swatch svg {
        width: 32px;
        height: 32px;
        border: 1px solid var(--catalog-border);
        flex: none;
      }
      .catalog-swatch code {
        display: block;
      }
      .catalog-swatch small {
        color: var(--catalog-muted);
      }
      #catalog-shapes {
        display: flex;
        flex-wrap: wrap;
        gap: 8px 20px;
        margin: 12px 0;
        font-size: 12px;
      }
    `,
  };
};
