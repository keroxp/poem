# Narrative Electron

デスクトップ試作はWeb版のエディタを使い、左に文書一覧、上に文字装飾とアウトラインの操作を配置しています。文書一覧では執筆サンプルと10万行のサンプルを切り替えられます。編集内容と履歴はウィンドウを開いている間、文書ごとに保持します。

## macOSで試す

リポジトリのルートから、Node.js 22.12以降で実行します。

```sh
npm --prefix web-editor ci
npm --prefix desktop ci
./scripts/run-app.sh --electron
```

ビルドだけを行うには `./scripts/build-app.sh --electron` を使います。起動中の同じワークツリー版は `./scripts/run-app.sh --electron --restart` でビルドし直せます。バックグラウンドでの起動には `--background` を付けます。アプリは `.build/electron/` 以下に生成され、初回のパッケージ作成時にElectronランタイムを取得します。

macOSのローカルビルドはアドホック署名です。ウィンドウ左下にワークツリーのブランチ名が表示され、アプリメニューの「このアプリについて」でコミットを確認できます。

## エディタ設定

サイドバーの「設定…」か、macOSのアプリメニューにある「設定…」（⌘,）で開きます。配色プリセット、本文の文字サイズ・行高・折り返し幅、見出し・引用・コードの色とフォントを調整できます。配色は本文、サイドバー、ツールバー、ステータスバー、ダイアログで共有されます。「システム」はOSのライト・ダーク切り替えに追従します。フォント欄には使用したいフォント名を入力できます。設定はこのワークツリーのElectron版に保存され、次の起動時に復元されます。

## Windows・Linuxでのビルド

対象OS上で同じ2つの `npm ci` を実行し、続いて `npm --prefix desktop run package` を実行します。出力は `.build/electron/` 以下です。

パッケージにはエディタのHTML、CSS、JavaScriptを同梱します。Electronはこれらをアプリ内のプロトコルで読み込みます。[ElectronのプロトコルAPI](https://www.electronjs.org/docs/latest/api/protocol/)

編集操作とショートカットは [Webエディタの操作一覧](../web-editor/README.md) を参照してください。
