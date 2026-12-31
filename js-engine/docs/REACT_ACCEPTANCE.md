# 実物Reactの受入結果

自作HTML parser、DOM、JavaScript parser/interpreter、layout/SVG出力で、無改変のReact/ReactDOM 18.2.0 UMD developmentを実行した。ページコードをhost eval/Function/node:vm、WebView、jsdomへ委譲していない。

| 元の受入条件 | 確認した証拠 |
|---|---|
| 固定した実物・取得元・license・ローカル再実行 | fixtures/vendor/react-18.2.0/manifest.json、MIT license、test/react-fixtures.test.mjsのhash検査 |
| createElementで始める | fixtures/react-counter.html / react-list.html。JSX変換なし |
| 初期DOMと描画にcounter 0 | test/react-counter.test.mjs、dist/react-counter-before.svg、共有診断mount passed |
| 座標クリックでstate 1/2/3 | 同テストで0→10まで全値検証。dist/react-counter-after3.svg / after10.svg |
| list追加/削除、条件表示、連続10操作、reload | test/react-list.test.mjs。key付きnodeの並べ替え/identity、detach、条件DOM、SVG text、reload初期化まで検証 |
| 偽Reactや直接DOM書換えで代用しない | fixtureは実物React.useState/createElementとReactDOM.createRoot/renderを使用。テストは座標クリックとtask queue進行だけを注入し、更新結果をDOM/SVGから読む |

`npm run demo:react` はcounterとlistのbefore/after SVG、各操作のtraceであるdist/react-acceptance.jsonを生成する。追加packageやnetworkは不要。`npm run check`、`npm run test:core`（258件）、`npm run demo`、`npm run diagnose:react:shared`も成功した。

DOM互換の初期範囲はattribute/style、deep clone、event phase/path/immediate stop、input/textareaのdirty value/default、checkbox/disabled、focus/blur。CSSの初期範囲はtag/class/id/compound/descendant/comma selector、specificity/important/source order、inherit、display、font/color、基本width/height/margin/padding。fixtures/css-report.htmlと専用テストで確認した。

これはCLI/SVGエンジンの受入で、一般のブラウザ互換性や全Reactアプリへの対応ではない。GUI、network browsing、modules/async/defer、完全なHTML5/CSS/ECMAScript、Promise、select/form submission、frame navigation、flex/grid等は未実装。CSS値/構文検証・inline flow/line metrics・WebIDLにも制限がある。virtual task queue/clockを明示的に進める。
