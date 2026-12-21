import { GroupRow, type LibraryRow } from "../LibraryList.tsx";
import type { LibraryGroup } from "@/store/library.ts";
import { FormatButtons, PaneToolbar } from "../Toolbar.tsx";
import { initialToolbar, type Toggle } from "@/store/toolbar.ts";
import { StatusBar } from "../StatusBar.tsx";
import { initialStatus } from "@/store/status.ts";
import { defineDerived, defineState, type ElementHandle } from "poetic";
import { jsx, type Child } from "poetic/jsx-runtime";
import { iconMarkup, iconNames, type IconName } from "@/icons.ts";
import type { EntryId } from "@/catalog/entries.ts";
import { settingsTabList } from "@/settings-view.ts";

const parser = new DOMParser();

// 本体の SVG だけは定義を複製せず、Poetic の JSX ランタイムに渡す。
function fromApp(item: Node, attributes: (el: Element) => object = () => ({})): Child {
  if (!(item instanceof Element)) return item.nodeType === Node.TEXT_NODE ? item.textContent : null;
  return jsx(item.localName, {
    ...Object.fromEntries([...item.attributes].map((a) => [a.name, a.value])),
    children: [...item.childNodes].map((child) => fromApp(child, attributes)),
    ...attributes(item),
  });
}

function icon(name: IconName, size = 16) {
  const svg = parser.parseFromString(iconMarkup(name), "text/html").querySelector("svg")!;
  return fromApp(svg, (el) => (el === svg ? { width: size, height: size } : {}));
}

function pressed(initial: string) {
  const [button, actions] = defineState(
    { value: initial },
    {
      toggle: (s) => ({ value: String(s.value !== "true") }),
    },
  );
  return { "aria-pressed": button.bind.value, onclick: actions.toggle };
}

function toolbar(inlineOnly = false) {
  const [sample, actions] = defineState({ state: { ...initialToolbar, bold: inlineOnly } }, {
    run: (s, { name }: { name: Toggle; pane: string }) => ({ state: { ...s.state, [name]: !s.state[name] } }),
    heading: (s, _pane: string, _button: ElementHandle) => ({ state: { ...s.state, heading: s.state.heading === "本文" ? "見出し1" : "本文" } }),
  });
  return inlineOnly
    ? <FormatButtons state={sample.bind.state} pane="sample" run={actions.run} />
    : <PaneToolbar state={sample.bind.state} pane="sample" run={actions.run} heading={actions.heading} />;
}

function settingsTabs() {
  const [state, actions] = defineState({ index: 0 }, { select: (_, { index }: { index: number }) => ({ index }) });
  return (
    <div class="settings-tabs" role="tablist" aria-label="設定の種類">
      {settingsTabList.map((tab, index) => (
        <button type="button" role="tab" aria-selected={state.bind.index.is(index)} onclick={actions.select.with({ index })}>{tab.label}</button>
      ))}
    </div>
  );
}

function statusBar() {
  const [sample, actions] = defineState({
    state: { ...initialStatus, desktop: true, message: "保存済み", position: "4行・12列", lineCount: "全 24 行" },
  }, {
    bottom: s => ({ state: { ...s.state, bottom: !s.state.bottom } }),
    outline: s => ({ state: { ...s.state, outline: !s.state.outline } }),
    backdrop: s => ({ state: { ...s.state, backdrop: !s.state.backdrop } }),
  });
  return <StatusBar state={sample.bind.state} toggleBottom={actions.bottom}
    toggleOutline={actions.outline} toggleBackdrop={actions.backdrop}
    openWindow={actions.backdrop} backdropMenu={actions.backdrop} />;
}

function rowGroup() {
  const [state, actions] = defineState(
    { selected: "" },
    {
      select: (_, { text }: { text: string }) => ({ selected: text }),
    },
  );
  return (text: string, meta?: string, initial: string | null = null) => {
    const row = defineDerived(state, (s) => ({
      current: !s.selected ? initial : s.selected === text ? "page" : null,
    }));
    return (
      <button class="list-row" aria-current={row.bind.current} onclick={actions.select.with({ text })}>
        <span class="list-row-label">{text}</span>
        {meta && <span class="list-row-meta">{meta}</span>}
      </button>
    );
  };
}

function menu() {
  const [state, actions] = defineState(
    { index: 0 },
    {
      pick: (_, { index }: { index: number }) => ({ index }),
    },
  );
  return (
    <div class="tool-menu list-view specimen-menu" role="menu">
      {["左サイドバー", "右サイドバー", "下部パネル"].map((name, index) => (
        <button
          class="list-row"
          role="menuitemradio"
          aria-checked={state.bind.index.is(index)}
          onclick={actions.pick.with({ index })}
        >
          <span class="menu-check list-row-icon">{icon("check")}</span>
          <span class="list-row-label">{name}</span>
        </button>
      ))}
    </div>
  );
}

const label = (text: string) => <span class="specimen-label">{text}</span>;
function newButton() {
  return <button type="button" class="panel-header-button bar-button" title="新規メモ（⌘N）" aria-label="新規メモ">{icon("plus")}</button>;
}

function panelHeader(collapse?: ReturnType<typeof panelToggle>["toggle"], collapsed: ReturnType<typeof panelToggle>["collapsed"] | boolean = false, shared = collapse !== undefined) {
  return (
    <header class="panel-header">
      <h2>
        文書 <span class="panel-count">3</span>
      </h2>
      {newButton()}
      <span class="tool-controls" data-shared={shared} data-collapsed={collapsed}>
        <button
          class={
            collapse ? "tool-collapse panel-header-button bar-button" : "tool-move panel-header-button bar-button"
          }
          aria-label="配置メニュー"
          aria-haspopup="menu"
          aria-expanded="false"
          {...(collapse ? { onclick: collapse } : {})}
        >
          {icon("more")}
        </button>
      </span>
    </header>
  );
}

function panelToggle() {
  const [panel, actions] = defineState({ collapsed: false }, { toggle: (s) => ({ collapsed: !s.collapsed }) });
  const state = defineDerived(panel, (s) => ({ collapsed: s.collapsed }));
  return { collapsed: state.bind.collapsed, toggle: actions.toggle };
}

const tab = (title: string, attrs: Record<string, string>) => (
  <div class="desktop-tab" role="tab" {...attrs}>
    <button class="desktop-tab-title">{title}</button>
    <button class="desktop-tab-close bar-button" aria-label="タブを閉じる">
      <svg
        viewBox="0 0 24 24"
        width="16"
        height="16"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M12 5v14" />
        <path d="M5 12h14" />
      </svg>
    </button>
  </div>
);

export const samples: Record<EntryId, () => Child> = {
  "button-base": () => (
    <div class="specimen-row">
      <button>通常</button>
      <button disabled>無効</button>
      <button class="dialog-primary">確定</button>
      <div class="app-dialog specimen-inline">
        <button data-destructive>削除</button>
      </div>
    </div>
  ),
  "button-bar": () => (
    <div class="specimen-row">
      <button class="bar-button">通常</button>
      <button class="bar-button" {...pressed("true")}>
        押下
      </button>
      <button class="bar-button" {...pressed("mixed")}>
        混在
      </button>
      <button class="bar-button" disabled>
        無効
      </button>
      <button class="bar-button" aria-haspopup="menu" aria-expanded="true">
        メニュー展開中
      </button>
    </div>
  ),
  "button-icon": () => (
    <div class="specimen-row">
      <div>
        {label("上端26px")}
        <button class="icon-button topbar-button bar-button" aria-label="上端">
          {icon("sidebarLeft")}
        </button>
      </div>
      <div>
        {label("見出し26px")}
        {newButton()}
      </div>
      <div>
        {label("設定26px")}
        <footer class="desktop-sidebar-footer specimen-inline"><button type="button" class="bar-button" title="設定（⌘,）" aria-label="設定">{icon("settings")}</button></footer>
      </div>
      <div>
        {label("ステータス24px")}
        <footer class="status">
          <button class="icon-button sidebar-toggle bar-button" {...pressed("true")} aria-label="パネル">
            {icon("sidebarLeft")}
          </button>
        </footer>
      </div>
    </div>
  ),
  "button-format": () => <div class="pane-toolbar">{toolbar(true)}</div>,
  "icon-catalog": () => (
    <div data-specimen="icon-grid">
      {iconNames.map((name) => (
        <div data-specimen="icon-cell">
          <div data-specimen="icon-pair">
            <span data-specimen="icon-small">{icon(name)}</span>
            <span data-specimen="icon-large">
              <span data-specimen="icon-guide"></span>
              {icon(name, 48)}
            </span>
          </div>
          <code data-specimen="icon-name">{name}</code>
        </div>
      ))}
    </div>
  ),
  "button-inline": () => (
    <div class="specimen-row">
      <button class="list-row-action">修正</button>
      <div class="notation-tooltip">
        <button class="notation-fix">修正</button>
      </div>
      <div data-specimen="copy">
        <button class="block-copy" aria-label="ブロックをコピー">
          {icon("copy")}
        </button>
      </div>
    </div>
  ),
  "bar-pane": () => <div class="pane-toolbar">{toolbar()}</div>,
  "bar-tabs": () => (
    <div class="specimen-stack">
      <div class="editor-group edge-top active">
        <header class="editor-group-header">
          <div class="desktop-tabs" role="tablist">
            {tab("選択中", { "aria-selected": "true" })}
            {tab("プレビュー", { "aria-selected": "false", "data-preview": "true" })}
          </div>
        </header>
      </div>
      <div id="editor" data-split="true">
        <div class="editor-group">
          <header class="editor-group-header">
            <div class="desktop-tabs" role="tablist">
              {tab("非アクティブペイン", { "aria-selected": "true" })}
            </div>
          </header>
        </div>
      </div>
    </div>
  ),
  "bar-settings-tabs": settingsTabs,
  "bar-status": statusBar,
  "bar-find": () => (
    <div class="find-bar">
      <div class="find-row">
        <button class="find-toggle bar-button" aria-label="置換を隠す" aria-expanded="true">
          {icon("chevronDown")}
        </button>
        <input class="find-input" aria-label="検索" value="川" />
        <button class="find-option bar-button" aria-label="大文字と小文字を区別" {...pressed("true")}>
          {icon("caseSensitive")}
        </button>
        <button class="find-option bar-button" aria-label="正規表現" {...pressed("false")}>
          {icon("regexp")}
        </button>
        <span class="find-count" role="status">
          1 / 3
        </span>
        <button class="find-action bar-button" aria-label="前の一致">
          {icon("arrowUp")}
        </button>
        <button class="find-action bar-button" aria-label="次の一致">
          {icon("arrowDown")}
        </button>
        <button class="find-action bar-button" aria-label="検索を閉じる">
          {icon("close")}
        </button>
      </div>
      <div class="find-row find-replace-row">
        <input class="find-input" aria-label="置換後" placeholder="置換後" />
        <button class="find-action bar-button">置換</button>
        <button class="find-action bar-button">すべて置換</button>
      </div>
    </div>
  ),
  "panel-header": () => {
    const row = rowGroup();
    return (
      <section data-specimen="panel">
        {panelHeader()}
        <div class="list-view">{row("朝の散歩")}</div>
      </section>
    );
  },
  "panel-tool": () => {
    const panel = panelToggle();
    const row = rowGroup();
    return (
      <div class="specimen-stack">
        <section class="desktop-tool" data-tool="library">
          {panelHeader(panel.toggle, panel.collapsed)}
          <div class="list-view">
            {row("川沿いで見たもの")}
            {row("次の散歩")}
          </div>
        </section>
        <section class="desktop-tool" data-tool="outline">
          {panelHeader(undefined, true, true)}
          <div>折りたたまれる本文</div>
        </section>
      </div>
    );
  },
  "panel-host": () => (
    <div class="specimen-row">
      <aside class="desktop-sidebar" data-specimen="sidebar">
        <nav class="desktop-notes desktop-tool">
          {panelHeader()}
          <div class="desktop-library list-view">{rowGroup()("朝の散歩")}</div>
        </nav>
      </aside>
      <section class="desktop-bottom-panel" data-specimen="bottom">
        <section class="notation-panel desktop-tool">
          <header class="panel-header">
            <h2>校正</h2>
          </header>
          {rowGroup()("子供 → 子ども")}
        </section>
      </section>
    </div>
  ),
  divider: () => (
    <div class="specimen-row">
      <div class="editor-split" data-direction="row" data-specimen="split">
        <div data-specimen="spacer">ペイン</div>
        <div
          class="editor-divider"
          role="separator"
          aria-label="ペイン境界"
          aria-orientation="vertical"
          tabindex="0"
        ></div>
        <div data-specimen="spacer">ペイン</div>
      </div>
      <div data-specimen="splitter">
        <div>道具</div>
        <div
          class="tool-splitter"
          role="separator"
          aria-label="道具境界"
          aria-orientation="horizontal"
          tabindex="0"
        ></div>
        <div>道具</div>
      </div>
      <div data-specimen="resizer">
        外側境界<div class="desktop-sidebar-resizer" role="separator" aria-label="外側境界" tabindex="0"></div>
      </div>
    </div>
  ),
  "list-row": () => {
    const row = rowGroup();
    return (
      <div class="list-view" data-specimen="list">
        {row("朝の散歩", "24行", "page")}
        {row("非選択（aria-current=false）", "10万行", "false")}
        {row("空のaria-currentは非選択。長い文書名の省略表示も確認", "補足", "")}
      </div>
    );
  },
  "list-tree": () => {
    const group: LibraryGroup = {
      name: "日々の記録", addLabel: "「日々の記録」に新規メモ", collapsed: false, editing: false, drop: null,
      notes: ["朝の散歩", "川沿いの観察"].map(label => ({ id: label, label, current: null, editing: false, draggable: "true" })),
    };
    const [sample, actions] = defineState({ group }, {
      open: (s, id: string, _pin: boolean) => ({ group: { ...s.group, notes: s.group.notes.map(note => ({
        ...note, current: note.id === id ? "page" : null,
      })) } }),
      select: (s, _name: string) => s,
      add: (s, _name: string) => s,
      command: (s, _action: string, _id: string, _arg?: string) => s,
      menu: (s, _id?: string, _group?: string) => s,
      register: (s, _kind: "note" | "group", _key: string, _row: LibraryRow, _signal: AbortSignal) => s,
      finish: (s, _accept: boolean, _byKey: boolean) => s,
      toggle: (s, _name: string) => ({ group: { ...s.group, collapsed: !s.group.collapsed } }),
    });
    return <div data-specimen="list"><GroupRow group={sample.bind.group} {...actions} /></div>;
  },
  "list-action": () => {
    const [more, actions] = defineState({ current: null as string | null }, {
      select: () => ({ current: "page" }),
    });
    return (
      <>
        <ul class="list-view">
          <li class="list-row">
            <button class="list-row-main">
              <span class="list-row-label">子供 → 子ども</span>
              <span class="list-row-meta">12行</span>
            </button>
            <button class="list-row-action">修正</button>
          </li>
        </ul>
        <button class="list-row list-row-more" aria-current={more.bind.current} onclick={actions.select}>
          もっと見る
        </button>
      </>
    );
  },
  "list-rename": () => (
    <div class="list-row" data-specimen="list">
      <input class="list-row-input" aria-label="名前" value="朝の散歩" />
    </div>
  ),
  "list-drop": () => (
    <div class="specimen-stack">
      <div class="desktop-group" data-drop-target>
        {rowGroup()("グループへのドロップ先")}
      </div>
      <div class="desktop-library" data-drop-target>
        {rowGroup()("ルートへのドロップ先")}
      </div>
      <div class="editor-group-header">
        <div class="desktop-tabs">
          {tab("ドラッグ元", { "data-dragging": "true" })}
          {tab("この前に挿入", { "data-drop": "before" })}
        </div>
      </div>
    </div>
  ),
  "field-input": () => (
    <div class="specimen-stack">
      <div class="settings-fields">
        <label>
          設定
          <input value="システムフォント" />
        </label>
        <label>
          無効
          <input value="変更不可" disabled />
        </label>
      </div>
      <div class="find-bar">
        <input class="find-input" aria-label="検索エラーの見本" value="[" aria-invalid="true" />
      </div>
      <div class="dialog-content">
        <label>
          リンク先
          <input value="https://example.com" />
        </label>
      </div>
    </div>
  ),
  "field-select": () => (
    <div class="settings-fields" data-specimen="fields">
      <fieldset>
        <legend>設定の入力</legend>
        <label>
          テーマ
          <select>
            <option>ペーパー</option>
            <option>ダーク</option>
          </select>
        </label>
        <label>
          文字サイズ
          <input type="number" value="15" min="11" max="28" />
        </label>
        <label>
          アクセント
          <input type="color" value="#245cc5" />
        </label>
        <label class="wallpaper-toggle">
          <input type="checkbox" checked />
          壁紙を表示
        </label>
        <label>
          透明度
          <input type="range" value="20" />
        </label>
      </fieldset>
    </div>
  ),
  "field-group": () => (
    <div class="settings-layout">
      <div class="settings-fields">
        <fieldset>
          <legend>本文</legend>
          <label>
            フォント
            <input value="システムフォント" />
          </label>
          <label>
            行の高さ
            <input type="number" value="28" />
          </label>
        </fieldset>
      </div>
      <div class="settings-preview">
        <h3>川沿いの散歩</h3>
        <p>橋の向こうで白い鳥が羽を休めていた。</p>
      </div>
    </div>
  ),
  "field-shortcut": () => (
    <fieldset class="shortcut-group">
      <legend>編集</legend>
      <div class="shortcut-row">
        <span>太字</span>
        <button class="shortcut-keys">⌘B</button>
      </div>
      <div class="shortcut-row">
        <span>未設定</span>
        <button class="shortcut-keys" data-empty="true">
          キーを追加
        </button>
      </div>
      <div class="shortcut-row" data-customized="true">
        <span>記録中</span>
        <button class="shortcut-keys" data-recording="true">
          キーを入力…
        </button>
      </div>
    </fieldset>
  ),
  "field-rule-list": () => (
    <div class="settings-proofreading">
      <div class="proofreading-list">
        <ul>
          <li>
            <span class="proofreading-rule-text" title="子供 → 子ども">
              子供 → 子ども
            </span>
            <span class="proofreading-rule-actions">
              <button class="list-row-action" aria-label="「子供」のルールを削除" title="「子供」のルールを削除">
                {icon("trash")}
              </button>
            </span>
          </li>
          <li>
            <span class="proofreading-rule-text" title="ウェブサイト → Webサイト">
              ウェブサイト → Webサイト
            </span>
            <span class="proofreading-rule-actions">
              <button
                class="list-row-action"
                aria-label="「ウェブサイト」のルールを削除"
                title="「ウェブサイト」のルールを削除"
              >
                {icon("trash")}
              </button>
            </span>
          </li>
        </ul>
      </div>
    </div>
  ),
  "menu-tool": menu,
  "menu-action": () => (
    <div class="editor-actions">
      <details open>
        <summary>文字装飾</summary>
        <div class="action-menu list-view">
          <button class="list-row"><span class="list-row-label">太字</span></button>
          <button class="list-row"><span class="list-row-label">ルビ…</span></button>
          <button class="list-row"><span class="list-row-label">リンクを編集…</span></button>
        </div>
      </details>
    </div>
  ),
  "tooltip-fix": () => (
    <>
      <div id="editor">
        <div class="cm-tooltip">
          <div class="notation-tooltip">
            <span>子供 → 子ども</span>
            <button class="notation-fix">修正</button>
          </div>
        </div>
      </div>
      <p>
        <span class="notation-warning">校正の警告下線</span>
      </p>
    </>
  ),
  "dialog-attribute": () => (
    <div class="specimen-stack">
      <div class="app-dialog specimen-static">
        <form class="dialog-form">
          <h2 class="dialog-title">リンクを編集</h2>
          <div class="dialog-content">
            <label>表示する文字 <input type="text" value="川沿い" /></label>
            <label>リンク先 <input type="text" placeholder="https://example.com" /></label>
          </div>
          <div class="dialog-actions">
            <button class="dialog-secondary" type="button">リンクを解除</button>
            <button type="button">キャンセル</button>
            <button class="dialog-primary" type="submit">保存</button>
          </div>
        </form>
      </div>
      <div class="specimen-row">
        <button data-open="ruby-dialog">ルビを開く</button>
        <button data-open="link-dialog">リンクを開く</button>
      </div>
    </div>
  ),
  "dialog-confirm": () => (
    <div class="specimen-stack">
      <div class="app-dialog specimen-static">
        <h2 class="dialog-title">メモを削除しますか？</h2>
        <div class="dialog-content"><p>この操作は取り消せません。</p></div>
        <div class="dialog-actions">
          <button type="button">キャンセル</button>
          <button type="button" class="dialog-primary" data-destructive>削除</button>
        </div>
      </div>
      <div class="specimen-row">
        <button data-catalog-alert>通知を開く</button>
        <button data-catalog-confirm>確認を開く</button>
        <button data-catalog-destructive>削除確認を開く</button>
      </div>
    </div>
  ),
  "dialog-settings": () => (
    <dialog id="editor-settings" open class="app-dialog specimen-dialog">
      <header>
        <h2>設定</h2>
        <button type="button" class="panel-header-button bar-button" title="閉じる" aria-label="閉じる">{icon("close")}</button>
      </header>
      {settingsTabs()}
      <div class="settings-layout" data-settings-panel>
        <div class="settings-fields">
          <fieldset>
            <legend>本文</legend>
            <label>
              文字サイズ
              <input type="number" value="15" />
            </label>
          </fieldset>
        </div>
      </div>
    </dialog>
  ),
  feedback: () => (
    <div class="specimen-stack">
      <p class="theme-status" role="status">
        テーマを読み込みました。<button>元に戻す</button>
      </p>
      <p class="theme-status" data-failed="true" role="status">
        テーマを読み込めませんでした。
      </p>
      <p class="proofreading-empty">該当するルールはありません。</p>
      <p class="dialog-error" id="link-error" role="alert">
        リンク先を入力してください。
      </p>
    </div>
  ),
  "content-marks": () => (
    <div id="editor">
      <div class="cm-editor">
        <div class="cm-scroller">
          <p>
            <span class="note-strong">太字</span>　<span class="note-emphasis">斜体</span>　
            <span class="note-underline">下線</span>　<span class="note-strike">取り消し線</span>
          </p>
          <p>
            <span class="note-inline-code">code</span>　<span class="note-dots">傍点</span>　
            <ruby class="note-ruby">
              川面<rt>かわも</rt>
            </ruby>
            　<span class="note-link">本文リンク</span>
          </p>
        </div>
      </div>
    </div>
  ),
  native: () => (
    <>
      <p class="specimen-label">Electron Menu：OS側で描画</p>
      <button title="これはブラウザ標準のtitle tooltipです">title tooltipの見本</button>
    </>
  ),
};
