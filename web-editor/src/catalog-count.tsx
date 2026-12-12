import { defineDerived, defineStore, html, type StanzaDefinition } from "poetic";
import { catalogResults } from "./catalog-results.ts";

export const CatalogCount = (): StanzaDefinition => {
  const results = defineStore(catalogResults);
  const count = defineDerived(results, ({ matched, total }) => ({
    label: `${matched} / ${total}部品`,
  }));
  return { view: html(<span>{count.bind.label}</span>) };
};
