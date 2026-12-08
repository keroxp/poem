<p align="center"><img src="desktop/assets/poem.png" alt="Poem のアイコン" width="128"></p>

# Poem

Poemは、Scrapboxに影響を受けたポエムエディタです。デスクトップ版はElectronで動きます。

## macOSで起動する

Node.js 22.18 以降と Xcode Command Line Tools が必要です。リポジトリのルートで実行します。

```sh
./scripts/run-app.sh
```

初回は pnpm の依存関係と Electron ランタイムを取得します。依存関係はルートの `package.json` と `pnpm-lock.yaml` にまとめています。ビルドだけなら `./scripts/build-app.sh`、起動中の同じワークツリー版を更新するには `./scripts/run-app.sh --restart` を使います。最前面に出さずに起動するには `--background` を付けます。

- [デスクトップ版の保存先、設定、Windows・Linuxでのビルド](desktop/README.md)
- [デザインガイド](DESIGN.md)
- [編集操作、Web版の起動、長文の計測結果](web-editor/README.md)
- [ワークツリーごとのアプリと保存先](AGENTS.md)

エディタとファイル保存のテストは `make test`、型チェックは `pnpm run typecheck` で実行できます。

## ライセンス

[GNU General Public License v3.0](LICENSE)（`GPL-3.0-only`）です。

ただし、アプリアイコン（[`desktop/assets/`](desktop/assets/LICENSE.md) 内の画像）はGPLの対象外で、All rights reserved です。
