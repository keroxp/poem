# Poem

Poem は、思いついたことを書き留め、あとから階層や書式を付けて整理できる文章編集アプリです。デスクトップ版は Electron で動きます。

## macOSで起動する

Node.js 22.18 以降と Xcode Command Line Tools が必要です。リポジトリのルートで実行します。

```sh
./scripts/run-app.sh
```

初回は npm の依存関係と Electron ランタイムを取得します。依存関係はルートの `package.json` と `package-lock.json` にまとめています。以前のチェックアウトに残っている `web-editor/node_modules` と `desktop/node_modules` は削除してください。ビルドだけなら `./scripts/build-app.sh`、起動中の同じワークツリー版を更新するには `./scripts/run-app.sh --restart` を使います。最前面に出さずに起動するには `--background` を付けます。

- [デスクトップ版の保存先、設定、Windows・Linuxでのビルド](desktop/README.md)
- [デザインガイド](DESIGN.md)
- [編集操作、Web版の起動、長文の計測結果](web-editor/README.md)
- [ワークツリーごとのアプリと保存先](AGENTS.md)

エディタとファイル保存のテストは `make test`、型チェックは `npm run typecheck` で実行できます。

## ライセンス

[GNU General Public License v3.0](LICENSE)（`GPL-3.0-only`）です。

ただし、アプリアイコン（[`desktop/assets/`](desktop/assets/LICENSE.md) 内の画像）はGPLの対象外で、All rights reserved です。
