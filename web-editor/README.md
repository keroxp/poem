# Poem Web エディタ試作

リポジトリのルートから起動します。Node.js 22.18 以降を使用します。

```sh
pnpm install --frozen-lockfile
./scripts/run-web.sh
```

ターミナルに表示されたローカル URL をブラウザで開きます。開発サーバーでは Electron の OS 連携（`window.poemDesktop`）を `src/dev-desktop.ts` がモックし、文書一覧・設定・右クリックメニューもブラウザ上で確認できます。メモはブラウザの localStorage に保存し、ファイルを表示などの OS 操作はコンソール出力だけです。モックを使わない Web 単体の表示には URL に `?desktop=off` を付けます。本番ビルドにモックは含まれません。モックの保存先が空のときは、動作確認用に「朝の散歩」と「10万行サンプル」を文書一覧へ書き出します（本番では空のメモ1枚だけです）。編集内容と履歴はタブを開いている間、文書ごとに保持します。

本文は中央寄せで、折り返し幅は標準840px、行高は標準28pxです（設定で変更できます。`?desktop=off` の Web 単体表示は設定画面がなく、最大700px幅・行高28px固定です）。先頭行がタイトルです。アウトラインモードでは見出しの行がトピックで、新しいトピックは見出し1（保存形式では `##`）として作ります。ルートの通常行は、文章モードと同じく段落です。文字装飾と階層は本文と別に管理するため、ブラウザ上でも本文を直接編集できます。

## Poetic の利用

本体 UI の移行範囲、作業順、完了条件は [Poetic 移行計画](POETIC-MIGRATION.md) を参照してください。

Poetic 関連のファイルは役割ごとに分けます。スタンザが増えたら `stanza/library/` など機能別のサブディレクトリにまとめます。

| 配置先 | 役割 | ファイル名の例 |
|---|---|---|
| `src/stanza/` | UI の定義・スタイル・振る舞い。部品内で完結する状態は `defineState` で管理 | `CatalogCount.tsx` |
| `src/store/` | 共有状態とアクション。スタンザには依存しない | `catalog.ts` |
| `src/channel/` | CSS と状態をつなぐ共有チャネル。最初に必要になった時点で作成 | `theme.ts` |

Vite で読み込むコードでは `@/store/catalog.ts` のように `@/` で `src/` を参照できます。Node が直接読み込むテストやその依存先では相対パスを使います。

[Poetic](https://github.com/keroxp/poetic) は GitHub のコミットを固定して使います。更新時はルートで `pnpm add github:keroxp/poetic#<コミットのSHA>` のプレースホルダーを実際の SHA に置き換えて実行し、`package.json` と `pnpm-lock.yaml` を一緒に更新します。Vite 8 が [tsconfig.json](tsconfig.json) の `jsxImportSource` を使って TSX を変換します。

[コンポーネントカタログ](component-catalog.html) は [Catalog](src/stanza/catalog/Catalog.tsx) をルートに、[ストア](src/store/catalog.ts) で絞り込み結果とテーマを共有します。開発サーバーの `/component-catalog.html` で「button-base」を検索すると1件になり、検索語を消すと全件に戻ります。検索中も各見本の入力値や開閉状態は維持され、テーマ変更時に見本を読み直します。

見本を追加するときは [部品の説明と CSS の参照先](src/catalog/entries.ts) と [見本の TSX](src/stanza/catalog/samples.tsx) に同じ ID を追加します。ID の対応は型検査で確認できます。各 iframe は独立した [Specimen](src/stanza/catalog/Specimen.tsx) をマウントして本体の CSS を読み込みます。参照欄には初回描画時の DOM を表示します。

[文書一覧](src/stanza/LibraryList.tsx) は [表示ストア](src/store/library.ts) のグループ名と文書 ID をキーに行を描きます。[library.ts](src/library.ts) は文書・グループの操作、保存、改名開始時の入力値とフォーカスを担当します。入力中の文字列は入力欄が保持し、保存通知はステータスバーだけを更新します。カタログのグループ行も本体の `GroupRow` を使います。

[文字装飾バーと Web 単体版の操作メニュー](src/stanza/Toolbar.tsx) は操作定義を共有します。[main.ts](src/main.ts) はペインごとに [createToolbarStore](src/store/toolbar.ts) で表示状態を持ち、対応する CodeMirror の選択範囲から更新します。ペインの表示状態は [workspace ストア](src/store/workspace.ts) にあり、ペインを破棄すると状態から取り除かれます（更新の計算は [workspace-panes.ts](src/workspace-panes.ts)）。Web 単体版のメニューは `details` の開閉を状態から決めます。

画面の骨組み（左右・下のパネル、上部バー、タイトル帯）は [App](src/stanza/App.tsx) が描き、`index.html` の本文は空です。パネルは [Panels](src/stanza/Panels.tsx)、道具の中身は [Tools](src/stanza/Tools.tsx)、開閉と測定の口は [panels ストア](src/store/panels.ts) です。エディタ部（タブ・分割ペイン・境界線・文字装飾バー）は [Workspace](src/stanza/Workspace.tsx) が [workspace ストア](src/store/workspace.ts) から描き、[workspace.ts](src/workspace.ts) は CodeMirror の状態とストアの更新だけを持ちます。ペインは親を固定し、`data-x/y/w/h` と CSS で配置します。フォーカスの移動は [focus-registry.ts](src/focus-registry.ts) の登録簿を使い、要素を探しません。本体の小型ダイアログは [dialog.ts](src/dialog.ts) がストアへ追加し、[Dialogs](src/stanza/Dialogs.tsx) が描きます（通知・確認・リンク・ルビ）。設定ダイアログは [SettingsDialog](src/stanza/SettingsDialog.tsx) です。[ルート](src/poetic-root.ts) は本体・カタログ・見本の各文書で一つずつ作り、部品ごとに既存の要素へ `mount` します。動的に外す部品は戻り値の `stop()` で購読も解除します。バーのボタンから開く [radio-menu.ts](src/radio-menu.ts) は開閉の要求と選択の処理だけを持ち、位置・外側クリック・キー操作・項目の描画は [RadioMenu](src/stanza/RadioMenu.tsx) と [ストア](src/store/radio-menu.ts) が担当します。道具（文書一覧・アウトライン・校正）の置き場所・折りたたみ・境目の比率は [tool-layout.ts](src/tool-layout.ts)（DOM に触れない判断）と [ストア](src/store/tools.ts) が持ち、見出しのボタンは [ToolControls](src/stanza/ToolControls.tsx)、2つ並んだ道具の境目は [ToolSplitter](src/stanza/ToolSplitter.tsx) が描きます。比率は [チャネル](src/tool-layout.channel.ts) で `<html>` の CSS 変数に写し、折りたたみの状態は見出しの `data-shared`・`data-collapsed` から CSS が読みます。[tools.ts](src/tools.ts) は保存と場所のメニューをつなぎます。道具の並びは、パネルの中の位置（`data-order`・`data-first`・`data-last`）から CSS が決めます。検索・置換バーは [FindBar](src/stanza/FindBar.tsx) が描画し、入力欄の値・キー操作・CodeMirror との連携は [search.ts](src/search.ts) のパネルに残します。バーごとの表示状態は [createFindStore](src/store/find.ts) で作ります。設定ダイアログの中身は [SettingsTabs](src/stanza/SettingsTabs.tsx) が描き、タブの選択・4つのタブ・左右キーの移動を受け持ちます（[SettingsDialog](src/stanza/SettingsDialog.tsx) が初めて開くときに載せます）。各タブは自分のスタンザの `connect` で入力欄・ファイル選択・保存まで行い、ボタンの操作は [createCommand の命令](src/settings-commands.ts) で受けます。「校正」は [ProofreadingPanel](src/stanza/ProofreadingPanel.tsx)、「キーボードショートカット」は [ShortcutsPanel](src/stanza/ShortcutsPanel.tsx)（グループ・行は入れ子のスタンザ。キーの録画・衝突の判定・保存もここ）、「エディター」は [DesignPanel](src/stanza/DesignPanel.tsx)、「ウィンドウ」は [WindowPanel](src/stanza/WindowPanel.tsx)（プレビューのドラッグもここ）です。入力欄の値は欄が持ち、状態が変わったときだけストアの値を `connect` で欄へ書き戻します。ファイル選択は各タブのラベルに組み込んだ input の[取っ手](src/stanza/file-input.ts)から読み、同じファイルを再選択できるように選択を解除します。起動直後から動く壁紙・背景・テーマ（[wallpaper.ts](src/wallpaper.ts)・[background.ts](src/background.ts)・[theme-settings.ts](src/theme-settings.ts)）は DOM の入力欄を持たず、起動時に作る[ウィンドウ](src/store/window.ts)と[エディター](src/store/design.ts)のストアに直接書き込みます。ボタンの有効・無効やドラッグの計算、表示状態は Poetic に依存しない [window-view.ts](src/window-view.ts)・[design-view.ts](src/design-view.ts)・[shortcut-view.ts](src/shortcut-view.ts)・[proofreading-view.ts](src/proofreading-view.ts) で作ります。ロジックの単体テストに加えて、[描画テスト](test/stanza.test.ts)では Vite で TSX を読み込み、`poetic/test` の `checkView` で DOM なしでテンプレートを検査します。

[アウトライン](src/stanza/OutlineList.tsx) は [outline-view.ts](src/outline-view.ts) が差分更新した見出しのうち、先頭1,000件の表示値と現在位置を受け取ります。[校正結果一覧と件数](src/stanza/FindingsList.tsx) は操作中のペインの結果を表示します。[notation.ts](src/notation.ts) の CodeMirror プラグインが検査と編集後の位置補正を行い、ジャンプと修正の対象を確認します。本文に重ねる校正ツールチップとその修正ボタンは CodeMirror の表示期間に合わせて生成します。

## 操作

| キー | 操作 |
| --- | --- |
| Enter | タイトルから本文へ移動。アウトラインでは、トピック（見出し）の行末で子の項目を作成。箇条書きでは同じ階層に次の項目を作成し、空の項目では階層を一つ上げる |
| Tab / ⇧Tab | 行と子孫を字下げ・字上げ。引用やコードの Tab はタブ文字を挿入し、⇧Tab は通常行に戻す。文章モードでは、段落と見出しを Tab で箇条書きにし、階層1の項目を ⇧Tab で段落に戻す |
| ⌘[ / ⌘]、⌃← / ⌃→ | 字上げ・字下げ |
| ⌥↑ / ⌥↓、⌃↑ / ⌃↓ | 同じ親の項目を子孫ごと移動 |
| ⇧⌥↑ / ⇧⌥↓ | 項目を子孫ごと上下に複製 |
| ⌥Tab / ⇧⌥Tab | 通常行、引用、コードを順方向・逆方向に切り替え |
| ⌘P | アウトラインモードのオン・オフ（下の状況表示のトグルと同じ。オフが文章モードで、新しいメモはオフで始まる） |
| ⌘D | 単語を選択。続けて押すと書字方向（後ろ）へ単語を1つずつ広げる |
| ⇧⌘D | 単語選択を縮める。起点を越えたら反転して前へ広げる |
| ⌘L | 行を選択。続けて押すと次の行を1行ずつ広げる |
| ⇧⌘L | 行選択を縮める。起点を越えたら反転して前の行へ広げる |
| ⌘B / ⌘I / ⌘U / ⌘E | 太字・斜体・下線・インラインコードを切り替え。装飾の末尾で押すと、次に入力する文字からその装飾を外す |
| ⇧⌘S / ⇧⌘B / ⌘J | 左・右のサイドバー、下部パネルを開閉（幅と高さは境界線のドラッグで変更） |
| ⌘\\ / ⇧⌘\\ | エディタを右・下に分割（境界線のドラッグで大きさを変更、ダブルクリックで均等） |
| ⌥⌘B | 背景を切り替え（`?desktop=off` では使えません） |
| ⌘Enter | 行とその子孫の後ろに同じ階層の空行を挿入。引用・コード内ではブロックを抜ける |
| ⇧⌘E / ⇧⌘R | 強調（傍点）の切り替え、ルビの追加・編集 |
| ⌘K | リンクを追加・編集 |
| ⌃⌘C | コードブロックを挿入、またはブロックを抜ける |
| ⌘F / ⌥⌘F | 検索バーを開く / 置換欄も開く。選択中の文字（短いもの）が検索語になる |
| ⌘G / ⇧⌘G | 次・前の一致（検索バー内の Enter / ⇧Enter でも移動） |
| Esc | 検索バーを閉じてエディタに戻る |
| ⌘Z / ⇧⌘Z | 取り消し・やり直し |

ダブルクリックとそのドラッグは `Intl.Segmenter` の単語単位で選択します。

検索バーには、一致数と何番目かの表示、大文字小文字の区別、単語単位、正規表現のスイッチがあります。置換欄では Enter で置換して次へ、⌥⌘Enter ですべて置換します（取り消しは1回）。正規表現では `$1` で捕捉した文字を使えます。置換後の文字は、置換前の最初の文字の太字・斜体などを引き継ぎます（リンクとルビは引き継ぎません）。

「文字装飾」メニューから太字、斜体、下線、取り消し線、インラインコード、強調（傍点）、ルビ、リンクを操作できます。ルビは文字を選んで（カーソルだけなら単語に対して）ボタンを押し、読みを入力します。ルビ付きの文字を選び直してボタンを押すと、編集と解除ができます。本文の Web URL は自動でリンクになります。リンクは ⌘クリック（Windows・Linux では Ctrl+クリック）で開き、右クリックで編集できます。引用とコードブロックには本文をコピーするボタンがあります。

別のメモを参照するリンクには `poem://page?title=メモのタイトル` を使います。

エディタは右・下に分割でき、分割したペインは同じ文書を別の位置で表示します。ペインごとにタブと文字装飾バーを持つので、分割したペインで別の文書を開くこともできます。上端に接するペインのタブは、分割していないときと同じく最上段に並びます。文書一覧や新規メモは、最後に操作したペインで開きます。同じ文書を複数のペインで開いているとき、編集はすべてのペインに反映され、取り消し・やり直しは文書ごとに1つの履歴で行います。ペインの最後のタブを閉じるとペインも閉じます。分割の状態とペインごとのタブは再起動後も保ちます。タブの見出しにある分割ボタンは、クリックで右に、⌥クリックで下に分割します。

メニューバーの「表示」メニューからも、左・右のサイドバー、下パネル、文字装飾バーを切り替えられます。キーボードショートカットは設定画面で変更できます。取り消し線・インラインコード・コードブロック・引用・すべての一致を選択・文字装飾バーの開閉は、初期キーがなく、設定画面で割り当てられます。

上の表は macOS の表記です。Windows・Linux では ⌘ のショートカットに Ctrl を使用し、コードブロックは Ctrl+Alt+C でも操作できます。ブラウザやOSがキーを予約している場合は「アウトライン」などのメニューから操作できます。エディタから Tab でフォーカスを移動するには、先に Escape を押します。

テーマと文字装飾の仕様、設定ダイアログから読み込める JSON テーマの形式は [THEME.md](THEME.md) を参照してください。

モデルのテストは `pnpm test`、型チェックは `pnpm run typecheck` で実行できます。

## 長文での確認

CodeMirror 6 が画面とその周辺の行を描画し、階層や装飾も同じ範囲から取得します。入力時は、変更に合わせて行スタイルと文字装飾の位置を更新します。[CodeMirror Guide](https://codemirror.net/docs/guide/#viewport)

`pnpm run build:dev` と `pnpm run preview` で開発ビルドを開き（本番ビルドには10万行サンプルが入りません）、macOS arm64 のヘッドレスブラウザを1440×900で使用しました。

- 短文の本文と10万行の先頭・中央・末尾付近で、キー入力をそれぞれ120回実行しました。`beforeinput` から2回目の `requestAnimationFrame` までを計測したため、入力時間の値には60Hzの描画フレーム待ちが含まれます。
- 10万行のサンプルを毎フレーム約120pxずつ、180フレーム連続でスクロールしました。フレーム間隔と、DOMに存在した行要素の最大数を記録しました。

| 測定項目 | Chromium 153 | WebKit 26.6 |
| --- | ---: | ---: |
| 短文入力 p95 | 32.7ms | 32ms |
| 10万行の先頭付近で入力 p95 | 33.2ms | 32ms |
| 10万行の中央付近で入力 p95 | 32.6ms | 33ms |
| 10万行の末尾付近で入力 p95 | 32.8ms | 32ms |
| 連続スクロール時のフレーム間隔 p95 | 16.8ms | 18ms |
| 連続スクロール時の DOM 行数の最大 | 62行 | 62行 |

Chromium では、改行のない10万字の段落の末尾でも同じ方法で60回入力し、p95は33.4msでした。両エンジンで幅320pxの表示と編集操作を確認しました。IMEの変換中テキストと確定は Chromium で変換イベントを送って確認しました。
