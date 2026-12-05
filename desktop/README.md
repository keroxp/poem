# Poem デスクトップ版

デスクトップ版はWeb版のエディタを使い、左に文書一覧、上に文字装飾とアウトラインの操作を配置しています。文書一覧で保存済みのメモを切り替えられます。

ワークツリー版・開発版（`make dev`）と、`--debug` を付けて起動したアプリはデバッグ用の表示になり、文書一覧に10万行の動作用サンプルが出ます。保存先に `Notes` フォルダがない状態で起動すると（初回起動時）、校正の動作確認用のサンプルメモも作ります。配布版と主チェックアウトの `main` の通常版はどちらも出さず、初回は空の `Notes` フォルダから始まります。

## macOSで試す

リポジトリのルートから、Node.js 22.18以降と Xcode Command Line Tools を使用します。

```sh
./scripts/run-app.sh
```

ビルドだけを行うには `./scripts/build-app.sh` を使います。起動中の同じワークツリー版は `./scripts/run-app.sh --restart` でビルドし直せます。バックグラウンドでの起動には `--background` を付けます。macOSのアプリは `.build/` 直下に生成されます。初回のビルド時に npm の依存関係とElectronランタイムを取得します。

macOSのローカルビルドはアドホック署名です。ウィンドウ左下にワークツリーのブランチ名が表示され、アプリメニューの「このアプリについて」でコミットを確認できます。

## ホットリロードで開発する

```sh
npm --prefix web-editor ci
npm --prefix desktop ci
make dev
```

`make dev`（`npm --prefix desktop run dev`）は、空いているポートで Vite の開発サーバーを起動し、それを読み込む Electron を起動します。`web-editor/` の変更は Vite の HMR でウィンドウに反映され、HMR で差し替えられないモジュールの変更ではページが再読み込みされます。`desktop/main.cjs`・`preload.cjs`・`notes.cjs` を変えたときは Electron が自動で再起動します。最前面に出さずに起動するには `npm --prefix desktop run dev -- --background` とします。

開発版は専用の保存先（`Poem Worktrees/dev-<ID>/`）とアプリ名「Poem Dev」を使うため、通常版やパッケージ版のメモには触れません。メインプロセスの再起動はウィンドウを強制終了するので、編集から700ms以内の変更は保存されない場合があります。パッケージ版（`./scripts/run-app.sh`）は従来どおり、ビルド済みのエディタを読み込みます。

## メモのファイル

「ファイル」メニューの「新規メモ」（⌘N）か、文書一覧の「+」でメモを作成できます。メモは編集が一段落すると自動保存され、アプリを閉じる際には残りの変更を書き込みます。「保存」（⌘S）で今すぐ保存できます。

「保存先を表示」から、そのワークツリーのElectron版が使う `Notes` フォルダを開けます。macOSの主チェックアウトの `main` では `~/Library/Application Support/Poem/Notes/`、ワークツリー版では `~/Library/Application Support/Poem Worktrees/<ID>/Notes/` に保存します。メモは1件ずつ `.poem` ファイルに保存し、ファイル名にはタイトルを使います（同じ名前があれば ` 2` などを付けます）。形式は Markdown に似せたテキストで、[web-editor/NOTE_FORMAT.md](../web-editor/NOTE_FORMAT.md) にまとめています。

一覧のメモを右クリックすると、名前の変更、ファイルの表示、ゴミ箱への移動ができます。ゴミ箱はElectron版の保存先にある `Trash` フォルダです。一覧にフォーカスした状態で ⌘Z / ⇧⌘Z を押すと、ゴミ箱への移動を取り消し・やり直しできます。履歴と長文サンプル（デバッグ用の表示のみ）の編集内容はウィンドウを開いている間保持されます。

## エディタ設定

サイドバーの「設定…」か、macOSのアプリメニューにある「設定…」（⌘,）で開きます。配色プリセット、本文の文字サイズ・行高・折り返し幅、トピック・引用・コードの色とフォントを調整できます。折り返し幅の標準は840pxで、ウィンドウが狭い場合は利用できる幅に合わせて縮みます。配色は本文、サイドバー、ツールバー、ステータスバー、ダイアログで共有されます。「システム」はOSのライト・ダーク切り替えに追従します。フォント欄には使用したいフォント名を入力できます。設定はこのワークツリーのElectron版に保存され、次の起動時に復元されます。

## Windows・Linuxでのビルド

対象OSで `npm --prefix web-editor ci` と `npm --prefix desktop ci` を実行し、続いて `npm --prefix desktop run package` を実行します。出力は `.build/electron/` 以下です。

## 配布用のビルドとリリース

`npm --prefix desktop run release` で、実行中のOS向けのインストーラを `.build/release/` に作ります（electron-builder）。ワークツリーに関係なく、アプリ名は「Poem」、バンドルIDは `io.github.keroxp.poem` です。

| OS | 成果物 | アーキテクチャ |
|---|---|---|
| macOS | `.dmg`（インストール用）・`.zip`（自動更新用） | arm64・x64 |
| Windows | NSIS インストーラ（`-setup.exe`） | x64・arm64 |
| Linux | AppImage | x64・arm64 |

保存先は、macOS では主チェックアウトの `main` と同じ `~/Library/Application Support/Poem/`、Windows では `%APPDATA%\Poem\`、Linux では `~/.config/Poem/` です。配布版を手元で起動すると通常版のメモを使うので、動作確認はワークツリー版で行ってください。

Electron の言語リソースは日本語と英語だけを同梱します。

アプリの `resources/licenses/` に、Poem のライセンス（`LICENSE.txt`）と、アプリに含まれるライブラリのライセンス表示（`THIRD_PARTY_NOTICES.txt`）を同梱します。後者はビルド時に `web-editor/package-lock.json` と `desktop/package-lock.json` から作ります。アプリでは「ヘルプ」メニューの「ライセンス情報」で開けます。

### 自動更新

配布版は [electron-updater](https://www.electron.build/auto-update) で、`keroxp/poem` の GitHub Releases に公開されたリリースを確かめます。下書きとプレリリースは対象外です。リポジトリが非公開の間は、アプリから取得できません。

- 起動して10秒後と、その後6時間ごとに確かめます。新しい版があれば知らせ、「ダウンロード」を選ぶと取得します。「あとで」を選んだ版は、起動している間は再び尋ねません。
- 取得が済むと「再起動して更新」を勧めます（macOS は Squirrel.Mac が取り込み終えてから）。選ぶとメモを保存してから終了し、入れ替えて起動します。「あとで」を選ぶと、次に終了したときに入れ替えます。終了が30秒以内に始まらないなど入れ替えに失敗したときは知らせ、終了時の保存の確認を元に戻します。
- 手動では、macOS はアプリメニュー、Windows・Linux は「ヘルプ」メニューの「アップデートを確認…」で確かめます。
- 更新に使うファイルは、electron-builder が作る `latest-mac.yml`・`latest.yml`・`latest-linux.yml`、アプリ内の `app-update.yml`、macOS の `.zip`、差分取得用の `.blockmap` です。どれも Releases に上げます。
- macOS の自動更新は、Developer ID で署名した版どうしでしか動きません。アドホック署名の版は手動で入れ替えてください。Linux は AppImage で起動したときだけ更新できます。
- 動作確認では、`POEM_UPDATE_CONFIG` に更新の設定ファイル（`app-update.yml` と同じ形式。例: `provider: generic` と `url:`）のパスを入れて起動すると、配布版でなくても更新を確かめます。配布版はこの変数を無視します。状態遷移は `web-editor/test/updater.test.ts` で確かめています。

### 署名と公証

証明書と資格情報は環境変数で渡します。リポジトリには置きません。

| 対象 | 環境変数 |
|---|---|
| macOS の署名 | `CSC_LINK`（Developer ID Application 証明書の `.p12`、パスかbase64）と `CSC_KEY_PASSWORD`。キーチェーンにある証明書を使うなら `CSC_NAME`（証明書名） |
| macOS の公証 | 次のどれか1組: `APPLE_API_KEY`（`.p8` のパス）・`APPLE_API_KEY_ID`・`APPLE_API_ISSUER` / `APPLE_ID`・`APPLE_APP_SPECIFIC_PASSWORD`・`APPLE_TEAM_ID` / `APPLE_KEYCHAIN_PROFILE`（`xcrun notarytool store-credentials` で保存した名前） |
| Windows の署名 | `WIN_CSC_LINK`（`.pfx`）と `WIN_CSC_KEY_PASSWORD` |

macOS は証明書があれば Hardened Runtime を有効にして署名し（権限は [entitlements.mac.plist](assets/entitlements.mac.plist)）、公証の資格情報があれば公証してアプリに公証結果を添付します。`--publish always` は、証明書（macOS は公証の資格情報も）がないと止まります。未署名のまま公開するときは `--allow-unsigned` を付けます。

証明書がない場合、macOS はアドホック署名、Windows は未署名になります。未公証の macOS 版は、配布先で初回に開くと警告が出て開けません。「システム設定」の「プライバシーとセキュリティ」にある「このまま開く」で許可する必要があります。未署名の Windows 版は SmartScreen の警告が出ます。

署名できたかは、macOS では次のコマンドで確かめられます。

```sh
codesign --verify --deep --strict --verbose=2 ".build/release/mac-arm64/Poem.app"
spctl --assess --type execute --verbose ".build/release/mac-arm64/Poem.app"
```

各OSの成果物は、そのOSでビルドします。Windows 版は Wine があれば macOS・Linux でも作れます（NSIS のアンインストーラ生成に使います）。

### リリースの手順

1. `desktop/package.json` の `version` を上げてコミットし、`main` に入れる。
2. そのコミットに同じ版のタグ（例: `v0.1.0`）を付けて push する。
3. 各OSのビルド環境で、タグをチェックアウトし、署名と公証の環境変数を設定して `GH_TOKEN=<トークン> npm --prefix desktop run release -- --publish always` を実行する。GitHub Releases の下書きに成果物が上がります。HEAD に `version` と同じタグがないとき、未コミットの変更があるとき、署名の証明書がないときは公開せずに止まります。
4. 下書きを確認して公開する。公開すると、配布版のアプリが更新として見つけます。macOS・Windows・Linux の成果物は同じ下書きにそろえてから公開してください。

Windowsでは [ICO](assets/poem.ico) を実行ファイルに埋め込みます。Linuxでは [透過PNG](assets/poem.png) を `resources/poem.png` に同梱し、ウィンドウアイコンに使います。配布用ランチャーには同じPNGか、拡大縮小できる [SVG原稿](assets/poem.svg) を使えます。

パッケージにはエディタのHTML、CSS、JavaScriptを同梱します。Electronはこれらをアプリ内のプロトコルで読み込みます。[ElectronのプロトコルAPI](https://www.electronjs.org/docs/latest/api/protocol/)

編集操作とショートカットは [Webエディタの操作一覧](../web-editor/README.md) を参照してください。
