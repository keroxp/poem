import { css, defineEach, defineStore, html, type StanzaDefinition } from "poetic";
import { catalogStore } from "@/store/catalog.ts";
import { CatalogControls } from "./CatalogControls.tsx";
import { CatalogEntry } from "./CatalogEntry.tsx";
import { CatalogTokens } from "./CatalogTokens.tsx";

export const Catalog = (): StanzaDefinition => {
  const catalog = defineStore(catalogStore);
  const rows = defineEach(
    catalog,
    (state) => state.rows,
    (row) => row.entry.id,
  );
  return {
    view: html(
      <div>
        <header class="catalog-header">
          <div>
            <span class="catalog-eyebrow">POEM / CURRENT IMPLEMENTATION</span>
            <h1>コンポーネントカタログ</h1>
            <p>既存のCSS・DOMを用いた部品の棚卸し。画面構成の変更案や、新しいスタイルの提案は含みません。</p>
          </div>
          <a href="/">エディタを開く</a>
        </header>
        <CatalogControls />
        <main>
          <details class="catalog-scope">
            <summary>このカタログの範囲・見方</summary>
            <p>
              見本は本体の style.css / desktop.css / list.css / settings.css / dialog.css / ui.css
              と、組み込みテーマを直接読み込みます。枠の大きさや配置だけを見本用に調整しています。クリック・開閉・選択はカタログ専用の動作です。本体の文書・設定・保存先には触れません。
            </p>
            <p>
              寸法はCSSの既定値と、現在のテーマ・見本幅での計測を区別しています。疑似状態のホバー・フォーカスはマウス／Tabで確認してください。未定義の状態を独自に補っていません。ソース欄に定義と使用箇所を記載しています。
            </p>
            <p>
              OSのメニュー・ツールチップ・ウィンドウ装飾は環境依存として別記。ブラウザの代替メニューはネイティブ表示の基準にはしません。エディタ本文の装飾は操作部品と分けて、末尾に収録しています。
            </p>
          </details>
          <CatalogTokens />
          <div id="catalog-entries">
            {rows.map((row) => (
              <CatalogEntry entry={row.bind.entry} visible={row.bind.visible} theme={catalog.bind.theme} />
            ))}
          </div>
          <p id="catalog-empty" hidden={catalog.bind.matched.is(0).not()}>
            該当する部品はありません。
          </p>
        </main>
      </div>,
    ),
    style: css`
      .catalog-header {
        display: flex;
        justify-content: space-between;
        align-items: start;
        gap: 24px;
        padding: 32px max(24px, calc((100vw - 1160px) / 2));
        border-bottom: 1px solid var(--catalog-border);
      }
      .catalog-eyebrow {
        font-size: 11px;
        letter-spacing: 0.08em;
        color: var(--catalog-muted);
      }
      .catalog-header p {
        max-width: 760px;
        color: var(--catalog-muted);
      }
      main {
        max-width: 1208px;
        padding: 0 24px 50px;
        margin: auto;
      }
      .catalog-scope {
        border-bottom: 1px solid var(--catalog-border);
        padding: 0 0 16px;
        color: var(--catalog-muted);
      }
      .catalog-scope p {
        max-width: 1000px;
      }
      @media (max-width: 700px) {
        .catalog-header {
          padding: 22px;
          flex-direction: column;
        }
        main {
          padding-inline: 14px;
        }
      }
    `,
  };
};
