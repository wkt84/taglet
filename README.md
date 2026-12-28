# Taglet

Taglet は、DICOM ファイルのタグを確認・編集するためのデスクトップアプリです。

CT、MR、RT Plan、RT Structure Set、RT Dose などの DICOM ファイルを開き、タグの内容をツリー形式で確認できます。一部の値はその場で編集して保存できます。

> Taglet は開発中のソフトウェアです。臨床判断や診療行為に直接使用しないでください。

## 主な機能

- DICOM タグのツリー表示
- Sequence / Item の展開・折りたたみ
- タグ番号またはタグ名による検索
- テキスト系 VR の編集
- 同じタグ番号の一括変更（親 Sequence 配下・ファイル全体・複数ファイル）
- multiple value の validation
- Tag / Sequence / Sequence Item の追加と削除（Sequence は Add Tag で SQ を選んで追加し、Item は Add Item で追加）
- Save / Save As
- 複数 DICOM ファイルをタブで表示
- ドラッグアンドドロップでファイルを開く
- Pixel Data タグを含む DICOM の軽量オープン
- CT / MR / RT Image / RT Dose などの画像表示
- WL / WW 調整
- zoom / pan / fit
- multi-frame 表示
- RT Plan の Beam's Eye View 表示
- RT Structure Set のスライス別輪郭表示
- GitHub Releases を使った自動更新確認

## インストール

最新版は GitHub Releases からダウンロードできます。

https://github.com/wkt84/taglet/releases/latest

### Windows

通常は次のファイルをダウンロードしてください。

```text
Taglet_<version>_Windows_x64.msi
```

`setup.exe` がある場合は、そちらも Windows x64 向けのインストーラーです。

```text
Taglet_<version>_Windows_x64-setup.exe
```

### macOS

Intel Mac の場合:

```text
Taglet_<version>_macOS_Intel.dmg
```

Apple Silicon Mac の場合:

```text
Taglet_<version>_macOS_AppleSilicon.dmg
```

### macOS で起動できない場合

現在の Taglet は Apple Developer ID による署名・notarization を行っていません。そのため macOS では、初回起動時に開発元を確認できない旨の警告が出ることがあります。

Taglet の配布元を信頼できる場合は、インストール後に次のコマンドで quarantine 属性を削除すると起動できます。

```bash
xattr -cr /Applications/Taglet.app
```

この操作に不安がある場合は、Release のバイナリを使用せず、ソースコードから自分でビルドしてください。

## 使い方

1. `Open` から DICOM ファイルを選択します。
2. タグ一覧が表示されます。
3. Sequence 行または Item 行をクリックすると、展開・折りたたみできます。
4. 検索欄にタグ番号やタグ名を入力すると、該当タグを探せます。
5. 編集可能な値は表の Value 欄で変更できます。
6. `Save` または `Save As` で保存します。

複数ファイルを開いた場合は、画面上部のタブで切り替えできます。

### 長い値の表示と編集

120 文字を超える値、または改行・タブを含む値は、一覧で先頭 120 文字までのプレビューと `View full value` ボタンを表示します。プレビューの改行は `↵`、タブは `⇥` で示します。検索結果も同じプレビューを使います。

`View full value` で全文ダイアログを開くと、タグ番号・名前・VR、現在の文字数、読み込み時の DICOM Length（バイト数）を確認できます。`Wrap text` で折り返しを切り替え、`Copy full value` で省略・置換前の全文をコピーできます。一括変更のプレビューでも長い値を全文表示できます。

編集可能な値はダイアログで編集し、`Apply` で VR の検証後に適用します。フォーカスを外しても確定しません。`Cancel` または Escape は変更を破棄します。読み取り専用の値は閲覧・コピーのみです。適用した変更をファイルに書き込むには、別途 `Save` または `Save As` を使ってください。

`Display` の `Table` でバックスラッシュ区切りの値を表にできます。`Columns` で列数を指定し、`Transpose` で表示行列を転置します。例えば MLC の2バンクを2行に並べてから転置すると、リーフごとの2列で比較できます。空の成分は `(empty)`、末尾の不足セルは `—` と表示します。Sequence の複数 Item を結合する機能ではありません。

XML として解析できる値には `XML format` が表示されます。要素をインデント表示し、文章とタグが混在する部分や `xml:space="preserve"` の部分はそのまま保持します。表と XML 整形は閲覧専用です。編集は `Original` で行い、コピー・保存には元の文字列（編集している場合は現在の入力）を使います。短い値でも、バックスラッシュ区切りや XML らしい値には `View full value` を表示します。

### タグの一括変更

編集可能なタグ行を選択して `Batch Edit` を押すか、行を右クリックして `Batch edit this tag…` を選びます。

- `Files`: 現在のファイル、または開いている複数ファイルから対象を選択します。
- `Scope`: ファイル全体、または親 Sequence 配下の全 Item を指定します。入れ子の Sequence も対象です。
- `New value`: 対象タグに設定する値を入力します。空欄にすると値を空にできます。
- `Preview`: ファイル、Sequence / Item の位置、Beam 名・番号、現在値、新しい値を確認します。チェックを外すと個別に除外できます。

例えば RTPlan の Beam 内のマシン ID を選び、Scope を Beam Sequence にすると、全 Beam の同じタグ番号をまとめて変更できます。複数ファイルでは Item 番号ではなく Sequence のタグ番号の階層で範囲を照合するため、Beam 数が異なるファイルも対象にできます。

一致するタグがないファイルは一覧に表示され、タグは追加されません。編集不可のタグと、既に新しい値になっているタグは変更対象外です。適用前に各 VR の値検証を行い、検証に失敗した場合は一括変更全体を適用しません。

Private タグ（Private Creator を含む奇数グループ）は一括変更の対象外です。テキスト系 VR の Private タグは個別編集できます。

適用後は未保存の状態です。変更した各ファイルを `Save` または `Save As` で保存してください。

`Save after applying` にチェックを入れると、適用後に変更したファイルをそれぞれ上書き保存します。保存はファイル単位なので、一括変更の前からあった未保存の変更も一緒に保存されます（該当するファイルはダイアログに表示します）。保存できなかったファイルは未保存（`*`）のまま残り、ファイルごとの理由を表示します。

### Private タグ

Private タグの Description は `[Private]` と表示します。同じデータセットまたは同じ Sequence Item の Private Creator が `HITACHI`（OXRAY のジンバル）か `RAYSEARCHLABS 2.0`（RayStation）で、RayStation v2025 の DICOM Conformance Statement に載っている要素は、`[Private] GimbalPanAngle` のように名前も表示します。読み込み時に Sequence と認識されたものは、通常の Sequence と同じように展開できます。ほかのメーカーの辞書や、`UN` の内容から Sequence を推定する機能はありません。

Private の `UN` がバイト配列で、末尾の空白・NULLを除いて 1〜10,240 バイトの印字可能 ASCII のみなら、文字列として表示します。改行・タブ・途中の NULL・非 ASCII 文字を含む値はこの文字列表示の対象外です。値の形から `CS?`・`SH?`・`LO?`・`LT?` を参考表示しますが（名前を表示する要素では、値の形によらず `DS?` のように辞書の VR を出します）、元の VR は `UN` のままで編集不可です。表示用の文字列で保存データを置き換えません。`LT?` は長さが 64 バイトを超え、複数値の区切りであるバックスラッシュを含まない場合の推定です。

保存前に Private Creator の整合性を確認します。追加・編集する Private 要素には、同じデータセットまたは同じ Sequence Item 内の、対応するグループ・ブロックの有効な `LO` Creator が必要です。対応する要素（Private Sequence を含む）を残したまま、その Creator を変更・空にする・削除する操作は保存できません。Creator を削除する場合は、そのブロックの要素も削除してください。親データセットや別 Item の Creator は使いません。

元から Creator が欠けている要素を変更せずに保持する場合は保存を許可します。検証に失敗した場合、変更はファイルにも保存用オブジェクトにも適用されません。

## Viewer

`Viewers` メニューから、ファイルの種類に応じた表示機能を開けます。

### Image Viewer

Pixel Data を持つ DICOM 画像を表示します。

対応している主な画像:

- CT
- MR
- RT Image
- RT Dose
- uncompressed grayscale image
- multi-frame image

主な操作:

- WL / WW 調整
- 簡易ヒストグラム操作
- zoom / pan / fit
- multi-frame の frame 切り替え

### BEV Viewer

RT Plan の Beam's Eye View を表示します。

主な表示内容:

- Beam 選択
- Control Point 選択
- Jaw
- MLC
- leaf width
- collimator angle
- 照射方向（治療室の図、arc の範囲と回転方向、BEV での患者の向き）
- OXRAY の Ring の角度とジンバルの Pan / Tilt（RayStation の private tag）
- OXRAY の可能性の注意（ジンバルの private tag がなく、Treatment Machine Name に `OXRAY` を含むビーム。通常のリニアックとして描いたままにします）
- ビームとコントロールポイントのパラメータ（エネルギー、Beam Meterset、Cumulative Meterset Weight、SAD / SSD、アイソセンターなど）
- 累積の割合と meterset、次のコントロールポイントまでの meterset（`(calculated)` は計算した値）

倍率、zoom、表示位置は、同じ RT Plan の beam 間で共通です。RT Plan に位置がない Jaw や、leaf の境界がない MLC は描かず、その旨を表示します。

### RT Structure Viewer

RT Structure Set の輪郭をスライスごとに表示します。

主な操作:

- スライス選択
- ROI の表示 / 非表示
- zoom / pan / fit

## 対応状況

Taglet は現在、以下を中心に対応しています。

- Implicit VR Little Endian
- Explicit VR Little Endian
- Explicit VR Big Endian（廃止された転送構文。保存時もバイト順を保ちます）
- Deflated Explicit VR Little Endian（開くときに展開し、保存時は編集を反映して再圧縮します。編集せずに保存した場合はファイルをそのまま保ちます。テキスト以外の要素の追加など、ファイルをその場で書き換えられない変更は保存できません）
- grayscale image
- 8 / 16 / 32 bit pixel data
- single-frame / multi-frame
- RT Plan BEV
- RT Structure Set contour

圧縮画像、RGB 画像、高度な 3D 表示、CT との RTSTRUCT overlay などは今後の検討対象です。

## 注意事項

- Taglet は DICOM ファイルを編集できるため、元ファイルのバックアップを取ってから使用してください。
- 上書き保存では、元ファイルのアクセス権（ACL）を引き継ぎます。macOS / Linux では所有者・グループも引き継ぎ、他のユーザーが所有するファイルなどで引き継げない場合は上書き保存できません（`Save As` を使ってください）。Windows では、ほかのアプリと同じく、保存したユーザーがファイルの所有者になります。また Windows では、読み取りが許可されていないファイルにも上書きできません（アクセス権を引き継げないため。別の名前で保存してください）。
- 保存はできたものの気をつけてほしいことがある場合は、警告を表示します。たとえば、Windows で旧版の一時ファイル（`.taglet-*.bak`）を削除できなかった場合や、シンボリックリンク経由の上書き保存中にリンクの指す先が変わった（またはリンクが削除された）場合です。
- 編集後のファイルが、すべての DICOM システムで受け入れられることは保証されません。
- Private tag や装置固有のタグは、意味を十分に確認してから編集してください。
- 医療機器としての認証を受けたソフトウェアではありません。

## 開発者向け

依存関係のインストール:

```bash
npm install
```

開発起動:

```bash
npm run tauri:dev
```

WSLg で描画まわりの警告が出る場合:

```bash
npm run tauri:dev:wsl
```

チェック:

```bash
npm run build
npm test
cd src-tauri
cargo check
cargo test
```

`npm test` は Node.js 24 で検証しています。

### 画面テスト（Playwright）

初回はテスト用 Chromium をインストールします。

```bash
npx playwright install chromium
npm run test:e2e
```

Playwright が Vite を `http://127.0.0.1:5174` で起動し、Chromium で一括変更画面をテストします。Tauri API はテスト側からモックを注入し、2 Beam / 3 Beam の RTPlan 相当データを読み込みます。Sequence の範囲、複数ファイル、個別除外、検証エラー、空値への変更と、保存コマンドに渡される編集結果を確認します。実ファイルの読み書きと Rust 側の値検証は、この画面テストの対象外です。

画面を表示して実行する場合:

```bash
npm run test:e2e -- --headed
```

失敗時のスクリーンショットと trace は `test-results/` に保存されます。

### Windows のテストビルド

リリースとは別に、テスト用の Windows ビルドを GitHub Actions で作れます（`.github/workflows/test-build.yml`）。タグやリリースは作らず、自動アップデート用のファイルも作りません。

テスト版は `Taglet Test`（識別子 `dev.taglet.app.test`、実行ファイル `taglet-test.exe`）という別のアプリとしてインストールされるので、リリース版と共存できます。インストール先や設定の保存先も別で、リリース版を開いたままテスト版をインストールしても、リリース版は終了されません。テスト版はファイルの関連付けをせず（`.dcm` をダブルクリックするとリリース版で開きます）、自動アップデートの確認もしません。設定は `src-tauri/tauri.test-build.conf.json` にあります。

- Actions タブの「Test Build (Windows)」で「Run workflow」を押し、ブランチを選んで実行する
- または、Pull Request に `build:windows` ラベルを付ける（付けている間は、push のたびにビルドし直す）
- テストだけでよい場合は、`test:windows` ラベルを付ける（Windows 上で `cargo test --lib` だけを実行し、インストーラーは作らない）

テスト版では、画面右下に、ファイルを開くのにかかった時間と起動にかかった時間が表示されます（開発者ツールのコンソールにも出力します）。開く時間は、合計のほか、読み込み（`read`、Rust 側）、受け渡し（`transfer`、結果の送信と解析）、表示（`render`、結果を受け取ってから表が描かれるまで）の内訳が出ます。起動時間は、プロセスが作られてから（Windows 以外では Rust 側の開始から）最初の画面が描かれるまでの時間です。内訳は次のとおりです（すべて同じ時計で測るので、問い合わせにかかる時間は入りません）。

- `process`: プログラムとライブラリの読み込み（Windows のみ）
- `init`: Tauri のプラグインと状態の準備
- `window`: ウィンドウと WebView2 の作成
- `load`: 画面の読み込みが始まるまで
- `page`: 画面の読み込みと最初の描画

WebView の作成が終わる前に画面の読み込みが始まった場合は、`load` が `window` より前に来ます（各区間は、起きた順に並べた時点の間の時間です）。コンソールには、各時点の、最初の時点からの経過時間も出力します（`ready` はイベントループの開始、`page_load` は Rust 側で見た読み込みの開始です）。ほかのビルドで表示するには、ビルド時に環境変数 `VITE_TAGLET_TIMINGS=1` を設定します。

インストーラー（`.msi` / `.exe`）は、実行結果ページの Artifacts から zip でダウンロードできます（14 日間保存）。同時に Windows 上で `cargo test --lib` も実行します。コード署名はしていないため、起動時に SmartScreen の警告が出ます（「詳細情報」→「実行」で起動できます）。

`Build Taglet`（`build.yml`）はリリース用です。ブランチで手動実行すると、ブランチ名のタグとリリースが作られるので、テストには使わないでください。

### macOS のテストビルド

macOS 用のテストビルドも、Windows と同じように作れます（`.github/workflows/test-build-macos.yml`）。Intel Mac 用（x86_64）の `Taglet Test.app` を、ディスクイメージ（`.dmg`）で作ります。リリース版の `Taglet.app` と共存でき、ファイルの関連付けや自動アップデートの確認をしないのも Windows と同じです。

- Actions タブの「Test Build (macOS)」で「Run workflow」を押し、ブランチを選んで実行する
- または、Pull Request に `build:macos` ラベルを付ける（付けている間は、push のたびにビルドし直す）
- テストだけでよい場合は、`test:macos` ラベルを付ける（macOS（Apple Silicon のランナー）上で `cargo test --lib` だけを実行し、アプリは作らない）

ディスクイメージは、実行結果ページの Artifacts から zip でダウンロードできます（14 日間保存）。署名していないので、`Taglet Test.app` をアプリケーションフォルダにコピーしたあと、次のコマンドで quarantine 属性を削除してから起動してください。

```bash
xattr -cr "/Applications/Taglet Test.app"
```

## ライセンス

MIT
