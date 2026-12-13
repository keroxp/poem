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

- [x] [ProofreadingPanel](src/stanza/ProofreadingPanel.tsx) では絞り込み語・表示上限・表示行を同じ `defineState` で更新する。固定版の `defineEach` は `defineDerived` を入力にできない。状態メッセージの非表示条件は `defineDerived` で求める。校正設定専用の共有ストアは削除した。
- [x] [ShortcutsPanel](src/stanza/ShortcutsPanel.tsx) では記録対象・修飾キー・エラーを `defineState` に置く。外部のキー割り当ても必要なため、局所状態の購読時に表示行を計算する。
- [x] [WindowPanel](src/stanza/WindowPanel.tsx) と [DesignPanel](src/stanza/DesignPanel.tsx) では参照から現在値を読み、差があるときだけ書き戻す。Poetic `48c5899` の通常の属性束縛は属性を更新し、`defineInitial` は初期化時だけ DOM プロパティを設定する。変更後の `value`・`checked` の同期には参照が必要。デザイン入力欄は確定時などに更新される `revision` を引き続き使う。

[イベントの回帰テスト](../scripts/poetic-events.cjs) で205件の一覧の追加表示・再絞り込み・削除後のフォーカス、ショートカットのエラー・修飾キー・取消・割り当て・初期化・タブ移動を確認した。

### 5. アクティブペインと表示文書の通知を区別する

- [x] [Workspace](src/workspace.ts) の `onActiveChange` はペイン切り替えと同じペインでの文書切り替えを区別し、校正・ステータス・文字装飾・アウトラインに通知する。一覧の選択と保存表示は文書 ID が変わるときだけ `onActiveDocumentChange` で更新する。
- [x] [active-editor.ts](src/active-editor.ts) は Workspace の現在のビューを読み出す。[校正](src/notation.ts) はビューごとのペイン切り替え購読を廃止した。タブ切り替えでは `setState` が旧プラグインを破棄した後に、新しいプラグインから表示を更新する。

[パネルの回帰テスト](../scripts/poetic-panels.cjs) で同じ文書の左右切り替え、同一ペインの別タブ選択、アクティブペインの閉鎖、分割・閉鎖後の校正ルール購読数を確認した。

### 6. 文書タイトル変更とタブ描画を分離する

- [x] [文書一覧](src/library.ts) は表示名が変わったときだけ文書 ID と新しい表示名を渡す。[Workspace](src/workspace.ts) はペインごとに対応するタブを保持し、タイトルのテキストだけを変更する。編集によるプレビューの固定も属性だけを変更する。
- [x] [一覧の回帰テスト](../scripts/poetic-library.cjs) で同一文書を開いた2ペインに改題と空タイトル時の本文プレビュー変更が届き、全タブの要素と3番目のペインのタブのフォーカスが維持されることを確認した。

### 4〜6 の検証記録

[通常版](http://localhost:26021/)、[Web 単体版](http://localhost:26021/?desktop=off)、[カタログ](http://localhost:26021/component-catalog.html) で回帰テストを実行した。保存状態と壁紙はブラウザのモックで確認した。

[性能測定](../scripts/poetic-baseline.cjs) は Chromium 159.0.8154.6 で実施した。各列は p95（ミリ秒）。変更前後ともスクロール中の DOM は最大54行だった。

| 版 | 短文 | 10万行の先頭付近 | 中央 | 末尾付近 | スクロール |
| --- | ---: | ---: | ---: | ---: | ---: |
| 変更前 b8c76c9 | 32.7 | 32.0 | 31.9 | 32.3 | 16.7 |
| 変更後 | 32.8 | 32.6 | 32.6 | 32.7 | 16.7 |

## 後続フェーズとの境界

| 時期 | 担当する変更 |
| --- | --- |
| Phase 5 | [Group](src/workspace.ts#L19) からヘッダー・タブの DOM 参照を分離。分割木、タブ順、プレビュー、文書モデルは Workspace に、選択やドロップ先の表示はペイン別ストアに置く。タブ、ヘッダー、境界線をスタンザで描き、[カタログのタブ](src/stanza/catalog/samples.tsx#L167) も共通化する |
| Phase 6 | [tools.ts](src/tools.ts) の DOM 順に依存する配置、パネル見出し、リサイズ、[一覧の新規作成ボタン](src/library.ts#L469) を移す |
| Phase 7 | [index.html](index.html) の外枠、ダイアログ、[ラジオメニュー](src/radio-menu.ts) の外枠、壁紙の表示層、開発用メニューを移す |

本文、履歴、選択、装飾は CodeMirror に残す。Phase 0 の検証に従い、本文の取り付け先は同じ親の下に固定して Island を使う。フォーカス、計測、ポインター捕捉、ドラッグデータ、テーマ CSS、画像読み込み、OS 連携は専用処理に残す。

各変更の共通テストとブラウザ確認は [移行計画の検証手順](POETIC-MIGRATION.md#検証と完了判定) に従う。
