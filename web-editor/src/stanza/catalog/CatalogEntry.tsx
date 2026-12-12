import { css, defineDerived, defineEach, defineState, html, type Props, type StanzaDefinition } from "poetic";
import type { Entry } from "@/catalog/entries.ts";
import { sourceExcerpt } from "@/catalog/presentation.ts";
import { CatalogPreview } from "./CatalogPreview.tsx";

export const CatalogEntry = (
  props: Props<{ entry: Entry; visible: boolean; theme: string }>,
): StanzaDefinition => {
  const [source, actions] = defineState({ markup: "" }, { loaded: (_, markup: string) => ({ markup }) });
  const entry = props.bind.entry.bind;
  const meta = defineDerived(props, ({ entry }) => ({
    tag: `${entry.category} / ${entry.status}`,
    note: entry.note + (entry.mount ? ` 展示用の調整：${entry.mount}` : ""),
    native: !entry.sources.length,
  }));
  const sources = defineEach(
    props,
    ({ entry }) => entry.sources.map(sourceExcerpt),
    (source) => source.title,
  );

  return {
    view: html(
      <article class="catalog-entry" id={entry.id} hidden={props.bind.visible.not()}>
        <header>
          <div>
            <span class="catalog-id">{entry.id}</span>
            <h3>{entry.name}</h3>
          </div>
          <span class="catalog-tag">{meta.bind.tag}</span>
        </header>
        <p class="catalog-description">{entry.description}</p>
        <CatalogPreview loaded={actions.loaded} entry={props.bind.entry} theme={props.bind.theme} />
        <div class="catalog-info">
          <dl>
            <dt>セレクタ</dt>
            <dd>{entry.selector}</dd>
          </dl>
          <dl>
            <dt>使用箇所</dt>
            <dd>{entry.uses}</dd>
          </dl>
          <dl>
            <dt>寸法・配置（CSS既定）</dt>
            <dd>{entry.size}</dd>
          </dl>
          <dl>
            <dt>状態・操作</dt>
            <dd>{entry.states}</dd>
          </dl>
        </div>
        <p class="catalog-notes">{meta.bind.note}</p>
        <details>
          <summary>実装の参照・DOM見本</summary>
          <div class="catalog-source">
            <div>
              <div>
                {sources.map((source) => (
                  <section>
                    <h4>{source.bind.title}</h4>
                    <pre>{source.bind.code}</pre>
                  </section>
                ))}
              </div>
              <p hidden={meta.bind.native.not()}>
                desktop/main.cjs / web-editor/src/dev-desktop.ts を参照。OS描画の見本は収録していません。
              </p>
            </div>
            <div>
              <h4>見本のDOM（本体マークアップの抽出または同等構造）</h4>
              <pre>{source.bind.markup}</pre>
            </div>
          </div>
        </details>
      </article>,
    ),
    style: css`
      :scope {
        border: 1px solid var(--catalog-border);
        background: var(--catalog-surface);
        border-radius: 6px;
        margin: 16px 0;
        overflow: hidden;
      }
      :scope > header {
        padding: 16px 18px 10px;
        display: flex;
        justify-content: space-between;
        gap: 16px;
        align-items: start;
      }
      .catalog-id {
        color: var(--catalog-muted);
        font:
          11px ui-monospace,
          monospace;
        margin-right: 8px;
      }
      .catalog-tag {
        font-size: 11px;
        border: 1px solid var(--catalog-border);
        padding: 2px 6px;
        border-radius: 3px;
        white-space: nowrap;
      }
      :scope .catalog-description {
        padding: 0 18px 12px;
      }
      .catalog-info {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px 26px;
        padding: 16px 18px;
      }
      .catalog-info dl {
        margin: 0;
      }
      .catalog-info dt {
        color: var(--catalog-muted);
        font-size: 11px;
        margin-bottom: 3px;
      }
      .catalog-info dd {
        margin: 0;
      }
      .catalog-notes {
        margin: 0;
        padding: 0 18px 14px;
        font-size: 12px;
        color: var(--catalog-muted);
      }
      :scope details {
        margin: 0 18px 14px;
      }
      :scope details > summary {
        font-size: 12px;
      }
      .catalog-source {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 16px;
        margin-top: 10px;
      }
      pre {
        margin: 0;
        max-height: 330px;
        overflow: auto;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        background: light-dark(#f3f3f5, #202124);
        border: 1px solid var(--catalog-border);
        padding: 12px;
        font:
          12px/1.65 ui-monospace,
          monospace;
      }
      .catalog-source h4 {
        font-size: 12px;
        margin: 6px 0;
        font-weight: 500;
      }
      @media (max-width: 700px) {
        .catalog-info,
        .catalog-source {
          grid-template-columns: 1fr;
        }
        :scope > header {
          flex-wrap: wrap;
        }
      }
    `,
  };
};
