# Arts-browser

## 概要

Rust製のtoyブラウザです。
html, cssを読み込み、pngの画像として出力します。

<img src="./output.png" width="400" >


## 動作

入力はexamples/test.html, example/test.cssから行います。

```bash
# html, cssを読み込みoutput.pngに出力する
cargo run
```


## 自作JavaScriptエンジン / React実行の実験版

[`js-engine/`](./js-engine/) に、独立したHTML/DOM/JavaScript/CSS/layout実装を追加しています。実物React/ReactDOM 18.2.0のstate更新、list/条件表示、Create React App初期画面のSVG描画とChrome基準との視覚比較を検証しています。上記のRust版とは別実装です。

```sh
cd js-engine
npm run check
npm run test:core
npm run demo:react
```

Node.js 22以上、追加npm依存なし。機能範囲・制限・視覚比較の再現方法は[js-engine/README.md](./js-engine/README.md)を参照してください。
