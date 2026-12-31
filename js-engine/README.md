# arts-browser

自作ブラウザエンジンと自作JavaScript実行器で、実物React/ReactDOM 18.2.0を動かしました。useState counterの0→10、key付きlistの追加・削除・並べ替え、条件表示、再ロードを座標クリックとDOM/SVGで検証済みです。

![CRA reference and owned-engine rendering](docs/assets/cra-comparison.png)

比較画像は左がChrome基準、右が自作エンジンです。既存のRust実装とは独立した実験用JavaScript実装です。

## 再現

Node.js 22以上。追加package・network不要。

```sh
npm run check
npm run test:core
npm run demo:react
npm run diagnose:react:shared
```

`demo:react`は次を生成します。

- `dist/react-counter-before.svg`、`react-counter-after3.svg`、`react-counter-after10.svg`
- `dist/react-list-before.svg`、`react-list-after10.svg`
- `dist/react-acceptance.json`（操作traceとreload結果）

258件のcoreテストが成功。受入の詳細と証拠は[React受入結果](docs/REACT_ACCEPTANCE.md)、実装範囲は[設計書](docs/ARCHITECTURE.md)を参照してください。

HTML解析・DOM・JavaScript解釈・CSS初期cascade/layout・イベント・task queueは自作です。無改変の実物配布ファイルをlocal script loaderから同じ実行環境へ読み込みます。host eval/Function/node:vm、WebView、jsdomへページコードを委譲していません。ホストNode.jsはfile IO・文字列/数値/時計などの基礎操作とCLIに使用します。

## 現在の形と制限

CLIから読み込み・座標操作を行いSVGを出力するエンジンです。ブラウザGUIやnetwork browsingは未実装。HTML/JavaScript/DOM/CSSはいずれも初期subsetで、全Reactアプリの互換性を保証するものではありません。Promise、modules/async/defer、完全なWebIDL・CSS・form機能などは未対応。信頼できるlocal fixtureを対象にします。

`npm run demo`は通常DOM counter、`npm run diagnose:react`はlibrary別の診断です。ReactDOM単独診断はReact未供給で停止するため、アプリの成否は共有診断を使ってください。共有診断は`dist/react-shared-diagnostic.json`へmount結果を保存します。

`npm test`と`npm run serve:fixtures`にはlocal portの待受権限が必要です。待受を使わずに`test:core`とReact再現コマンドを実行できます。検証サーバーはエンジンのnetwork機能ではありません。

## CRA標準初期画面の比較（受入完了）

Create React Appの公式MITテンプレート/ロゴをcommit固定し、同じReact tree/CSSを基準Chromeと自作エンジンで描画しています。

```sh
npm run compare:cra
```

この比較コマンドはmacOSのGoogle ChromeとImageMagickを使用します（coreテストの実行には両方とも不要です）。Chromeは独立した基準描画と、自作エンジンが生成したSVGのPNG化にだけ使います。actual側のDOM/JS/layoutは引き続き自作です。

生成後の結果は`dist/cra/comparison.png`（左=基準、右=自作）、`diff.png`、`comparison.json`。画像/数値/コード指紋は`dist/cra/history/`にも保存します。

初回のnormalized MAE 0.803585から、画像・viewport単位・Flex中央配置・汎用フォント計測の改善で**0.000279796**まで低減しました。主要boxの最大差は**0.0126px未満**。同一コードで2回安定合格し、258件のcore/React操作回帰も成功したため、視覚受入を完了しました。

[CRA視覚受入と制限](docs/CRA_VISUAL.md)を参照してください。比較は800×600・reduced motionの静止画です。フォント幅/kerningはmacOS CoreTextで一般の文字メトリクスを取得してcacheし、自作のline/box layoutで使用します。ページ座標やスクリーンショットをactualへ貼り付ける方式ではありません。
