# Poem デスクトップ版

デスクトップ版はWeb版のエディタを使い、左に文書一覧、上に文字装飾とアウトラインの操作を配置しています。文書一覧で保存済みのメモと10万行の動作用サンプルを切り替えられます。

## macOSで試す

リポジトリのルートから、Node.js 22.18以降と Xcode Command Line Tools を使用します。

```sh
./scripts/run-app.sh
```

ビルドだけを行うには `./scripts/build-app.sh` を使います。起動中の同じワークツリー版は `./scripts/run-app.sh --restart` でビルドし直せます。バックグラウンドでの起動には `--background` を付けます。macOSのアプリは `.build/` 直下に生成されます。初回のビルド時に npm の依存関係とElectronランタイムを取得します。

旧アプリ「Narrative」が起動中の場合は、閉じてから Poem を起動してください。

macOSのローカルビルドはアドホック署名です。ウィンドウ左下にワークツリーのブランチ名が表示され、アプリメニューの「このアプリについて」でコミットを確認できます。

## ホットリロードで開発する

```sh
npm --prefix web-editor ci
npm --prefix desktop ci
make dev
```

`make dev`（`npm --prefix desktop run dev`）は、空いているポートで Vite の開発サーバーを起動し、それを読み込む Electron を起動します。`web-editor/` の変更は Vite の HMR でウィンドウに反映され、HMR で差し替えられないモジュールの変更ではページが再読み込みされます。`desktop/main.cjs`・`preload.cjs`・`notes.cjs` を変えたときは Electron が自動で再起動します。最前面に出さずに起動するには `npm --prefix desktop run dev -- --background` とします。

開発版は専用の保存先（`Narrative Worktrees/dev-<ID>/`）とアプリ名「Poem Dev」を使うため、通常版やパッケージ版のメモには触れません。メインプロセスの再起動はウィンドウを強制終了するので、編集から700ms以内の変更は保存されない場合があります。パッケージ版（`./scripts/run-app.sh`）は従来どおり、ビルド済みのエディタを読み込みます。

## メモのファイル

「ファイル」メニューの「新規メモ」（⌘N）か、文書一覧の「+」でメモを作成できます。メモは編集が一段落すると自動保存され、アプリを閉じる際には残りの変更を書き込みます。「保存」（⌘S）で今すぐ保存できます。

「保存先を表示」から、そのワークツリーのElectron版が使う `Notes` フォルダを開けます。macOSの主チェックアウトの `main` では `~/Library/Application Support/Narrative/Notes/`、ワークツリー版では `~/Library/Application Support/Narrative Worktrees/<ID>/Notes/` に保存します。Poem は既存のメモと設定を引き継ぐため、これまでの保存先を使います。メモは1件ずつ `.poem` ファイルに保存し、ファイル名にはタイトルを使います（同じ名前があれば ` 2` などを付けます）。形式は Markdown に似せたテキストで、[web-editor/NOTE_FORMAT.md](../web-editor/NOTE_FORMAT.md) にまとめています。旧形式（JSON）のメモは `node web-editor/scripts/migrate-legacy-notes.ts <保存先のフォルダ>` で一度だけ変換します。アプリは旧形式を読みません。

一覧のメモを右クリックすると、名前の変更、ファイルの表示、ゴミ箱への移動ができます。ゴミ箱はElectron版の保存先にある `Trash` フォルダです。一覧にフォーカスした状態で ⌘Z / ⇧⌘Z を押すと、ゴミ箱への移動を取り消し・やり直しできます。履歴と長文サンプルの編集内容はウィンドウを開いている間保持されます。

## エディタ設定

サイドバーの「設定…」か、macOSのアプリメニューにある「設定…」（⌘,）で開きます。配色プリセット、本文の文字サイズ・行高・折り返し幅、見出し・引用・コードの色とフォントを調整できます。折り返し幅の標準は840pxで、ウィンドウが狭い場合は利用できる幅に合わせて縮みます。配色は本文、サイドバー、ツールバー、ステータスバー、ダイアログで共有されます。「システム」はOSのライト・ダーク切り替えに追従します。フォント欄には使用したいフォント名を入力できます。設定はこのワークツリーのElectron版に保存され、次の起動時に復元されます。

## Windows・Linuxでのビルド

対象OSで `npm --prefix web-editor ci` と `npm --prefix desktop ci` を実行し、続いて `npm --prefix desktop run package` を実行します。出力は `.build/electron/` 以下です。

Windowsでは [ICO](assets/poem.ico) を実行ファイルに埋め込みます。Linuxでは [透過PNG](assets/poem.png) を `resources/poem.png` に同梱し、ウィンドウアイコンに使います。配布用ランチャーには同じPNGか、拡大縮小できる [SVG原稿](assets/poem.svg) を使えます。

パッケージにはエディタのHTML、CSS、JavaScriptを同梱します。Electronはこれらをアプリ内のプロトコルで読み込みます。[ElectronのプロトコルAPI](https://www.electronjs.org/docs/latest/api/protocol/)

編集操作とショートカットは [Webエディタの操作一覧](../web-editor/README.md) を参照してください。
