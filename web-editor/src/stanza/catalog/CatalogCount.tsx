import { defineDerived, defineStore, html, type StanzaDefinition } from "poetic";
import { catalogStore } from "@/store/catalog.ts";

export const CatalogCount = (): StanzaDefinition => {
  const results = defineStore(catalogStore);
  const count = defineDerived(results, ({ matched, total }) => ({
    label: `${matched} / ${total}部品`,
  }));
  return {
    view: html(
      <output id="catalog-count" aria-live="polite">
        {count.bind.label}
      </output>,
    ),
  };
};
