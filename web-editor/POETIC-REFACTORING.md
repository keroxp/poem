# Poetic 移行 Phase 5 前の旧実装の調査ノート

2026-12-14、Poem `227a058` 時点。[移行計画](POETIC-MIGRATION.md) の Phase 4 完了後にソースを調べた。以下は作業順の提案。特に 5 と 6 はタブ移行時の更新範囲を決めるために先に整理したい。

## Phase 5 前の整理候補

### 1. 旧共通ツールバーの表示制御を削除する

旧実装ではアクティブ文書の有無を `html[data-no-document]` に書き出していた。唯一の参照先はデスクトップ版で[常時非表示の共通バー](src/desktop.css#L131) だった。

- [x] `data-no-document` の書き込みと、共通バー用の空文書・開閉・背景・フェード指定を取り除く。共有セレクターのステータスバー側は残す。
- [x] [ペイン別の表示条件](src/desktop.css#L544) と Web 単体版の共通バーを維持する。

[通常版](http://localhost:26518/) で分割後の両ペインの開閉と最後のタブを閉じた後の非表示を確認した。開閉にはテスト用ショートカットを使った。分割時は最後のタブを閉じるとペインごと消えるため、空ペインとの同居は片側の `data-empty` を変更して CSS のみ確認した。[Web 単体版](http://localhost:26518/?desktop=off) と [カタログ](http://localhost:26518/component-catalog.html) も [ツールバーの回帰テスト](../scripts/poetic-toolbar.cjs) で確認した。

### 2. 要素自身のイベントをスタンザに宣言する

[LibraryList](src/stanza/LibraryList.tsx#L73)、[Toolbar](src/stanza/Toolbar.tsx#L39)、[StatusBar](src/stanza/StatusBar.tsx) の例に沿い、対応するイベントは JSX の属性に移し、`defineHandler` またはコマンドの `send` に接続した。

- [x] [WindowPanel](src/stanza/WindowPanel.tsx#L28) の入力とポインター操作、[DesignPanel](src/stanza/DesignPanel.tsx#L17) の色入力とテーマ選択
- [x] [ProofreadingPanel](src/stanza/ProofreadingPanel.tsx#L36) の絞り込みと送信、[AttributeForm](src/stanza/AttributeForm.tsx#L34) のリンク・ルビの送信
- [x] [SettingsTabs](src/stanza/SettingsTabs.tsx#L14) の左右キー、[CatalogControls](src/stanza/catalog/CatalogControls.tsx#L16) の検索・絞り込み・テーマ選択

壁紙のドラッグ開始位置とポインター ID はインスタンス別の `defineState` に置き、ドラッグ中の表示をそこから導出する。外部購読とその解除は `connect` に残した。

[イベントの回帰テスト](../scripts/poetic-events.cjs) を追加した。[通常版](http://localhost:26518/) でリンク・ルビの送信、配色変更とリセット、左右キーの折り返し、校正ルールの追加・絞り込み・ファイル読み込み、設定の再表示を確認した。壁紙はブラウザのモックで画像選択と位置変更を確認し、ドラッグ終了は実際のマウス操作、取消とキャプチャ喪失は合成イベントで検証した。[カタログ](http://localhost:26518/component-catalog.html) の検索・分類・状態・テーマ変更も確認した。

### 3. スタンザ外から内部 DOM を探す箇所を減らす

- [x] [FindBar](src/stanza/FindBar.tsx) が検索欄と置換欄の参照、入力、キー操作を持つ。[CodeMirror のパネル](src/search.ts) は検索条件の同期と本文操作を担当する。入力欄の出現順への依存を削除した。
- [x] [LibraryList](src/stanza/LibraryList.tsx) が文書 ID とグループ名で行の参照を管理する。[文書一覧](src/library.ts#L96) は改名やフォーカス復帰の対象をキーで指定する。行を破棄するときは、移動先で登録し直した参照を残す。
- [x] [PaneToolbar](src/stanza/Toolbar.tsx#L54) がメニューの起点となるボタンの参照を渡す。[ペインの破棄時](src/main.ts#L308) はそのペインの開閉状態を見てメニューを閉じる。

[通常版](http://localhost:26518/) で [検索・置換](../scripts/poetic-events.cjs)、[改名・グループ間移動後のフォーカス](../scripts/poetic-library.cjs)、[メニューを開いたままのペイン閉鎖](../scripts/poetic-toolbar.cjs) を確認した。検索の変換中 Enter は合成イベント、改名中の自動保存は Chromium の IME エミュレーションで確認した。[Web 単体版](http://localhost:26518/?desktop=off) と [カタログ](http://localhost:26518/component-catalog.html) の回帰テストも通過した。

### 4. 設定パネルの局所状態と手動同期を整理する

- [ ] [ProofreadingPanel](src/stanza/ProofreadingPanel.tsx#L77) の表示上限・絞り込み条件と、[ShortcutsPanel](src/stanza/ShortcutsPanel.tsx#L100) のショートカットの記録対象・押下キー・エラーのうち、表示に使う状態を `defineState` にまとめる。表示値は `defineDerived` で計算できるか検討する。
- [ ] [WindowPanel](src/stanza/WindowPanel.tsx#L111) と [DesignPanel](src/stanza/DesignPanel.tsx#L153) の手動書き戻しを点検する。固定中の Poetic が `value` と `checked` の DOM プロパティを同期できるか確かめ、入力途中の値や IME を保てる範囲で移す。

### 5. アクティブペインと表示文書の通知を区別する

[workspace.ts の setActive](src/workspace.ts#L197) は、[active-editor.ts](src/active-editor.ts) 経由で校正に、`notifyActive()` 経由でステータス・文字装飾・アウトライン・文書一覧に通知する。同じペインでの [show](src/workspace.ts#L429) は後者だけを呼ぶ。

- [ ] Workspace をアクティブペインの正本とし、各購読者が必要とする変更を明示する。ペイン変更と同一ペイン内の文書変更を区別し、校正プラグインの生成・破棄との順序も確認する。
- [ ] 同じ文書の左右切り替え、同一ペインの別タブ選択、アクティブペインの閉鎖で、校正・アウトライン・保存状態が表示文書に追従することを確認する。

### 6. 文書タイトル変更とタブ描画を分離する

[library.ts の changed](src/library.ts#L181) はタイトルまたは本文プレビューが変わると、一覧の該当行を更新した後に `workspace.renderTabs()` を呼ぶ。[renderTabs](src/workspace.ts#L210) は全ペインから呼ばれ、各タブの DOM とリスナーを作り直す。

- [ ] 一覧からの全再描画指示を文書 ID 単位の表示名変更通知に置き換える。タイトルが空の文書では本文プレビューの変更も拾う。
- [ ] 同一文書を複数ペインで開き、該当するタブすべてに変更が届き、無関係なペインのタブやフォーカスが維持されることを確認する。

## 後続フェーズとの境界

| 時期 | 担当する変更 |
| --- | --- |
| Phase 5 | [Group](src/workspace.ts#L19) からヘッダー・タブの DOM 参照を分離。分割木、タブ順、プレビュー、文書モデルは Workspace に、選択やドロップ先の表示はペイン別ストアに置く。タブ、ヘッダー、境界線をスタンザで描き、[カタログのタブ](src/stanza/catalog/samples.tsx#L167) も共通化する |
| Phase 6 | [tools.ts](src/tools.ts) の DOM 順に依存する配置、パネル見出し、リサイズ、[一覧の新規作成ボタン](src/library.ts#L469) を移す |
| Phase 7 | [index.html](index.html) の外枠、ダイアログ、[ラジオメニュー](src/radio-menu.ts) の外枠、壁紙の表示層、開発用メニューを移す |

本文、履歴、選択、装飾は CodeMirror に残す。Phase 0 の検証に従い、本文の取り付け先は同じ親の下に固定して Island を使う。フォーカス、計測、ポインター捕捉、ドラッグデータ、テーマ CSS、画像読み込み、OS 連携は専用処理に残す。

各変更の共通テストとブラウザ確認は [移行計画の検証手順](POETIC-MIGRATION.md#検証と完了判定) に従う。
